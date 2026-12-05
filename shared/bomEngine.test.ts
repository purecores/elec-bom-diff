import { describe, expect, it } from 'vitest';
import sampleDataJson from './sampleData.json';
import {
  buildAlignedHierarchyDiff,
  classifyMaterialCategory,
  compareBoms,
  crossCheckVcList,
  parseBomDataset,
  reallocateBomToTemplate,
} from './bomEngine';
import type { ComparisonOptions, SampleBundle } from './types';

const sampleData = sampleDataJson as SampleBundle;

const defaultOptions: ComparisonOptions = {
  scope: 'electrical',
  mode: 'global-leaf',
  applySubstitutes: false,
  substitutes: sampleData.vcList.substitutes,
  selectedL2Groups: [],
};

describe('Electrical BOM Engine (RS-I C4 CONTROL ground truth)', () => {
  const bomA = parseBomDataset(sampleData.bomA);
  const bomB = parseBomDataset(sampleData.bomB);

  it('detects VC hierarchy style on 20557599 and EPLAN flat style on 20577407', () => {
    expect(bomA.sourceStyle).toBe('vc-hierarchy');
    expect(bomB.sourceStyle).toBe('eplan-flat');

    const elecGroupsA = bomA.l2Groups.filter((g) => g.isElectrical).map((g) => g.code);
    const elecGroupsB = bomB.l2Groups.filter((g) => g.isElectrical).map((g) => g.code);
    expect(elecGroupsA).toEqual([
      'E031RS0001',
      'I031RS0001',
      'E_0451X',
      'E_0441X',
      'E_0471X',
      'E_0472X',
      'E_0473X',
      'E031RS00LP',
    ]);
    expect(elecGroupsB).toEqual(elecGroupsA);
  });

  it('produces exact global leaf diff statistics using SAP exploded quantities', () => {
    const result = compareBoms(bomA, bomB, defaultOptions);

    expect(result.summary.totalUnique).toBe(170);
    expect(result.summary.matchCount).toBe(81);
    expect(result.summary.movedCount).toBe(38);
    expect(result.summary.qtyDiffCount).toBe(33);
    expect(result.summary.onlyACount).toBe(8);
    expect(result.summary.onlyBCount).toBe(10);

    // Operating box panel difference between 20557599 and 20577407
    const panelRow = result.rows.find((r) => r.component === '851165876');
    expect(panelRow).toBeDefined();
    expect(panelRow?.status).toBe('only_a');
    expect(panelRow?.category).toBe('core');
    expect(panelRow?.qtyA).toBe(1);
    expect(panelRow?.qtyB).toBe(0);

    // PLC 8DO module difference
    const plcModule = result.rows.find((r) => r.component === '851159383');
    expect(plcModule).toBeDefined();
    expect(plcModule?.status).toBe('qty_diff');
    expect(plcModule?.category).toBe('core');
    expect(plcModule?.qtyA).toBe(5);
    expect(plcModule?.qtyB).toBe(4);
  });

  it('keeps shared assembly kits intact in kit-aware mode', () => {
    const result = compareBoms(bomA, bomB, {
      ...defaultOptions,
      mode: 'kit-aware',
    });

    expect(result.sharedKitSNumbers).toContain('111537716');
    expect(result.sharedKitSNumbers).toContain('851054228');

    const relayKit = result.rows.find((r) => r.component === '111537716');
    expect(relayKit).toBeDefined();
    expect(relayKit?.isKit).toBe(true);
    expect(relayKit?.qtyA).toBe(12);
    expect(relayKit?.qtyB).toBe(12);

    const switchKit = result.rows.find((r) => r.component === '851054228');
    expect(switchKit).toBeDefined();
    expect(switchKit?.isKit).toBe(true);
    expect(switchKit?.qtyA).toBe(10);
    expect(switchKit?.qtyB).toBe(10);
  });

  it('compares independently per L2 group in group-leaf mode', () => {
    const result = compareBoms(bomA, bomB, {
      ...defaultOptions,
      mode: 'group-leaf',
    });

    const terminalRows = result.rows.filter((r) => r.component === '166325830');
    expect(terminalRows.length).toBeGreaterThanOrEqual(3);
    expect(terminalRows.map((r) => r.groupKey).sort()).toEqual([
      'E_0441X',
      'E_0451X',
      'E_0471X',
    ]);
  });

  it('cross-checks VC checklist S-numbers against BOM A', () => {
    const vcCheck = crossCheckVcList(sampleData.vcList, bomA, bomB);
    expect(vcCheck.totalVcItems).toBe(128);
    expect(vcCheck.selectedCount).toBe(33);
    expect(vcCheck.matchedInBomA).toBeGreaterThanOrEqual(32);
  });

  it('classifies material categories accurately', () => {
    expect(classifyMaterialCategory('CONTROL PANEL B550/H760/T4', 'PC')).toBe('core');
    expect(classifyMaterialCategory('MODULE 8DO', 'PC')).toBe('core');
    expect(classifyMaterialCategory('TERMINAL 2,5MM2', 'PC')).toBe('terminal');
    expect(classifyMaterialCategory('CABLE 5X0,75MM²; CE', 'M')).toBe('cable');
    expect(classifyMaterialCategory('END SLEEVE FOR STRANDS 1,5MM²', 'PC')).toBe('consumable');
    expect(classifyMaterialCategory('DUMMY PLUG', 'PC')).toBe('consumable');
  });

  it('builds aligned original-Excel hierarchy diff with parent conflict rollups', () => {
    const hierarchy = buildAlignedHierarchyDiff(bomA, bomB, defaultOptions);
    expect(hierarchy.sections.length).toBe(8);
    expect(hierarchy.sections.map((s) => s.l2Code)).toEqual([
      'E031RS0001',
      'I031RS0001',
      'E_0451X',
      'E_0441X',
      'E_0471X',
      'E_0472X',
      'E_0473X',
      'E031RS00LP',
    ]);

    // Check E_0471X parent S-number 851165309 bubbles up the CONTROL PANEL 851165876 conflict
    const sec471 = hierarchy.sections.find((s) => s.l2Code === 'E_0471X');
    expect(sec471?.nodeA).not.toBeNull();
    expect(sec471?.nodeB).not.toBeNull();
    const plateGroup = sec471?.nodeA?.children.find((c) => c.component === '851165309');
    expect(plateGroup).toBeDefined();
    expect(plateGroup?.subtreeConflictCount).toBe(2); // 851165876 (CONTROL PANEL) + 851054242 (DUMMY PLUG)
    const panelLeaf = plateGroup?.children.find((c) => c.component === '851165876');
    expect(panelLeaf?.conflictState).toBe('only_self');
    expect(panelLeaf?.selfTotalQty).toBe(1);
    expect(panelLeaf?.counterpartQty).toBe(0);
  });

  it('reallocates EPLAN BOM B onto VC BOM A hierarchy in exact VC order with surplus pool', () => {
    const realloc = reallocateBomToTemplate(bomA, bomB, 'A', {
      scope: 'electrical',
      allowCrossGroup: true,
      applySubstitutes: false,
      substitutes: sampleData.vcList.substitutes,
    });

    expect(realloc.summary.totalTemplateLeaves).toBe(477);
    expect(realloc.summary.sameGroupFullCount).toBe(301);
    expect(realloc.summary.crossGroupFullCount).toBe(149);
    expect(realloc.summary.shortageRowCount).toBe(27);
    expect(realloc.summary.surplusItemCount).toBe(44);
    expect(realloc.summary.fulfillmentRate).toBe(94.3);

    // Check E_0471X > 851165309 > 851165876 CONTROL PANEL is marked missing with 0 allocated
    const sec471 = realloc.sections.find((s) => s.l2Code === 'E_0471X');
    const plateS3 = sec471?.templateNode?.children.find((c) => c.component === '851165309');
    expect(plateS3?.subtreeShortageCount).toBe(2);
    const panelLeaf = plateS3?.children.find((c) => c.component === '851165876');
    expect(panelLeaf?.reallocStatus).toBe('missing');
    expect(panelLeaf?.needQty).toBe(1);
    expect(panelLeaf?.allocatedQty).toBe(0);

    // Check E_0471X surplus contains 166325880 DIODE CLAMP (+4)
    const diodeSurplus = sec471?.surplusItems.find((s) => s.component === '166325880');
    expect(diodeSurplus).toBeDefined();
    expect(diodeSurplus?.surplusQty).toBe(4);
    expect(diodeSurplus?.isCompletelyExtra).toBe(true);
  });
});
