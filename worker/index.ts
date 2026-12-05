import sampleBundleJson from '../shared/sampleData.json';
import { compareBoms, crossCheckVcList, parseBomDataset } from '../shared/bomEngine';
import { RS_ELECTRICAL_GROUPS } from '../shared/l2Catalog';
import type {
  BomComparisonResult,
  ComparisonOptions,
  RawBomDataset,
  SampleBundle,
} from '../shared/types';

export interface Env {
  ASSETS: Fetcher;
}

const sampleBundle = sampleBundleJson as SampleBundle;

const DEFAULT_OPTIONS: ComparisonOptions = {
  scope: 'electrical',
  mode: 'global-leaf',
  applySubstitutes: false,
  substitutes: sampleBundle.vcList.substitutes,
  selectedL2Groups: [],
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function buildCsvReport(result: BomComparisonResult): string {
  const headers = [
    'Status',
    'Category',
    'Component',
    'Description',
    'UoM',
    'Qty_A',
    'Qty_B',
    'Delta',
    'Groups_A',
    'Groups_B',
    'Substitute_Note',
  ];
  const lines = [headers.join(',')];
  for (const row of result.rows) {
    const groupsA = Object.entries(row.groupsA)
      .map(([g, q]) => `${g}:${q}`)
      .join(' | ');
    const groupsB = Object.entries(row.groupsB)
      .map(([g, q]) => `${g}:${q}`)
      .join(' | ');
    lines.push(
      [
        row.status,
        row.category,
        row.component,
        row.description,
        row.uom,
        row.qtyA,
        row.qtyB,
        row.delta,
        groupsA,
        groupsB,
        row.substituteApplied ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

async function handleApi(request: Request, url: URL): Promise<Response> {
  const path = url.pathname;

  if (request.method === 'GET' && path === '/api/health') {
    return jsonResponse({
      ok: true,
      service: 'elec-bom-diff-worker',
      runtime: 'cloudflare-workers',
      timestamp: new Date().toISOString(),
      groupsCatalogCount: Object.keys(RS_ELECTRICAL_GROUPS).length,
    });
  }

  if (request.method === 'GET' && path === '/api/samples') {
    return new Response(JSON.stringify(sampleBundle), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=300',
      },
    });
  }

  if (request.method === 'GET' && path === '/api/samples/diff') {
    const modeParam = url.searchParams.get('mode');
    const scopeParam = url.searchParams.get('scope');
    const mode =
      modeParam === 'group-leaf' || modeParam === 'kit-aware'
        ? modeParam
        : 'global-leaf';
    const scope =
      scopeParam === 'all' || scopeParam === 'mechanical'
        ? scopeParam
        : 'electrical';

    const bomA = parseBomDataset(sampleBundle.bomA);
    const bomB = parseBomDataset(sampleBundle.bomB);
    const comparison = compareBoms(bomA, bomB, {
      ...DEFAULT_OPTIONS,
      mode,
      scope,
    });
    const vcCheck = crossCheckVcList(sampleBundle.vcList, bomA, bomB);
    return jsonResponse({ comparison, vcCheck });
  }

  if (request.method === 'POST' && path === '/api/compare') {
    try {
      const body = (await request.json()) as {
        bomA?: RawBomDataset;
        bomB?: RawBomDataset;
        options?: Partial<ComparisonOptions>;
      };
      if (!body.bomA?.rows || !body.bomB?.rows) {
        return jsonResponse(
          { error: 'Both bomA and bomB datasets with rows are required.' },
          400
        );
      }
      const parsedA = parseBomDataset(body.bomA);
      const parsedB = parseBomDataset(body.bomB);
      const options: ComparisonOptions = {
        ...DEFAULT_OPTIONS,
        ...body.options,
      };
      const result = compareBoms(parsedA, parsedB, options);
      return jsonResponse(result);
    } catch (err) {
      return jsonResponse(
        {
          error:
            err instanceof Error ? err.message : 'Failed to process BOM compare',
        },
        400
      );
    }
  }

  if (request.method === 'POST' && path === '/api/export/csv') {
    try {
      const body = (await request.json()) as { result?: BomComparisonResult };
      if (!body.result?.rows) {
        return jsonResponse({ error: 'Missing comparison result payload.' }, 400);
      }
      const csv = buildCsvReport(body.result);
      const safeName = `BOM_Diff_${body.result.metaA.orderNo || 'A'}_vs_${body.result.metaB.orderNo || 'B'}.csv`;
      return new Response(csv, {
        status: 200,
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="${safeName}"`,
        },
      });
    } catch (err) {
      return jsonResponse(
        {
          error: err instanceof Error ? err.message : 'CSV export failed',
        },
        400
      );
    }
  }

  return jsonResponse({ error: 'API endpoint not found', path }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApi(request, url);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
