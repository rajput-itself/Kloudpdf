import {
  CORPORATE_ROUTE_IDS,
  CorporateRouteId,
  LEGACY_TOOL_ALIASES,
} from '../config/site';
import { TOOLS } from '../config/tools';
import { ToolId } from '../types';

export type ResolvedRoute =
  | { kind: 'home'; canonicalPath: '/'; redirectTo?: string }
  | { kind: 'tool'; toolId: ToolId; canonicalPath: `/${ToolId}/`; redirectTo?: string }
  | {
      kind: 'corporate';
      corporateId: CorporateRouteId;
      canonicalPath: `/${CorporateRouteId}/`;
      redirectTo?: string;
    }
  | { kind: 'not-found'; canonicalPath: null; redirectTo?: string };

const TOOL_IDS_SET = new Set<string>(TOOLS.map((t) => t.id));
const CORPORATE_IDS_SET = new Set<string>(CORPORATE_ROUTE_IDS);

function resolveAliasOrId(segment: string): ToolId | null {
  const aliased = LEGACY_TOOL_ALIASES[segment];
  if (aliased && TOOL_IDS_SET.has(aliased)) return aliased as ToolId;
  if (TOOL_IDS_SET.has(segment)) return segment as ToolId;
  return null;
}

/**
 * Resolves pathname + hash into canonical clean trailing-slash routes,
 * preserving backward-compatible #/ tool links and preventing redirect loops.
 */
export function resolveAppRoute(pathname: string, hash: string): ResolvedRoute {
  const cleanHash = hash.replace(/^#\/?/, '').trim();
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';

  // Legacy hash route compatibility (#/merge, #/edit, #about, etc.) on root path
  if (cleanHash && normalizedPath === '/') {
    if (cleanHash === 'tools' || cleanHash === 'tools-section') {
      return { kind: 'home', canonicalPath: '/' };
    }
    if (CORPORATE_IDS_SET.has(cleanHash)) {
      const corp = cleanHash as CorporateRouteId;
      return {
        kind: 'corporate',
        corporateId: corp,
        canonicalPath: `/${corp}/`,
        redirectTo: `/${corp}/`,
      };
    }
    const hashTool = resolveAliasOrId(cleanHash);
    if (hashTool) {
      return {
        kind: 'tool',
        toolId: hashTool,
        canonicalPath: `/${hashTool}/`,
        redirectTo: `/${hashTool}/`,
      };
    }
    return { kind: 'not-found', canonicalPath: null };
  }

  // Strip index.html cleanly on direct static hits
  if (normalizedPath === '/' || normalizedPath === '/index.html') {
    if (normalizedPath === '/index.html') {
      return { kind: 'home', canonicalPath: '/', redirectTo: '/' };
    }
    return { kind: 'home', canonicalPath: '/' };
  }

  if (normalizedPath === '/404' || normalizedPath === '/404.html') {
    return { kind: 'not-found', canonicalPath: null };
  }

  // Expect single-segment top-level routes (/merge/, /about/, /privacy/, etc.)
  const trimmed = normalizedPath.replace(/^\//, '');
  if (!trimmed || trimmed.includes('/')) {
    return { kind: 'not-found', canonicalPath: null };
  }

  if (CORPORATE_IDS_SET.has(trimmed)) {
    const corp = trimmed as CorporateRouteId;
    const target = `/${corp}/` as const;
    return {
      kind: 'corporate',
      corporateId: corp,
      canonicalPath: target,
      redirectTo: pathname === target ? undefined : target,
    };
  }

  const matchedTool = resolveAliasOrId(trimmed);
  if (matchedTool) {
    const target = `/${matchedTool}/` as const;
    return {
      kind: 'tool',
      toolId: matchedTool,
      canonicalPath: target,
      redirectTo: pathname === target ? undefined : target,
    };
  }

  return { kind: 'not-found', canonicalPath: null };
}
