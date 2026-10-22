import fs from 'fs';
import path from 'path';
import { writeJson, readJsonIfExists } from '../discovery/write-json';
import type { DiscoveryResult } from '../discovery/types';
import { PATHS } from '../lib/paths';
import { emptyIntelligenceArtifacts } from './load-artifacts';
import { classifyWebsite } from './site-classify';
import type { SiteClassification } from './site-classification-types';

/** Interim classification from the public crawl only. Not the final execution plan. */
export function writePublicClassification(
  discovery: DiscoveryResult,
  now?: string
): SiteClassification {
  const classification = classifyWebsite(
    { ...emptyIntelligenceArtifacts(), discovery },
    { now: now ?? new Date().toISOString() }
  );
  fs.mkdirSync(path.dirname(PATHS.publicClassificationFile), { recursive: true });
  writeJson(PATHS.publicClassificationFile, classification);
  return classification;
}

export function readPublicClassification(): SiteClassification | null {
  return readJsonIfExists<SiteClassification>(PATHS.publicClassificationFile);
}
