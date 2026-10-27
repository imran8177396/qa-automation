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
  now?: string,
  filePath: string = PATHS.publicClassificationFile
): SiteClassification {
  const classification = classifyWebsite(
    { ...emptyIntelligenceArtifacts(), discovery },
    { now: now ?? new Date().toISOString() }
  );
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  writeJson(filePath, classification);
  return classification;
}

export function readPublicClassification(
  filePath: string = PATHS.publicClassificationFile
): SiteClassification | null {
  return readJsonIfExists<SiteClassification>(filePath);
}
