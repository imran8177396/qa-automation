import type { SelectorCandidate, SelectorProposal } from './types';

export interface ProposalElement {
  page: string;
  locator: string | null;
  accessibleName: string | null;
  elementKind?: string | null;
  locatorStable?: boolean;
}

function roleLocator(kind: string | null | undefined, name: string): SelectorCandidate | null {
  if (kind === 'button' || kind === 'submit-button') {
    return { locator: `getByRole('button', { name: '${name}' })`, accessibleName: name, source: 'role-name' };
  }
  if (kind === 'link' || kind === 'logo-link') {
    return { locator: `getByRole('link', { name: '${name}' })`, accessibleName: name, source: 'role-name' };
  }
  if (kind === 'text-input' || kind === 'email-input' || kind === 'search-field') {
    return { locator: `getByLabel('${name}')`, accessibleName: name, source: 'role-name' };
  }
  return null;
}

/**
 * Review-only alternatives from inventory evidence.
 * A candidate is eligible only when it is unique and keeps the same accessible name.
 */
export function proposeSelectors(input: {
  pageUrl: string | null;
  failedLocator: string | null;
  elements: ProposalElement[];
}): SelectorProposal {
  const page = input.pageUrl;
  const onPage = page ? input.elements.filter((row) => row.page === page && row.locator) : [];
  const failed = onPage.find((row) => row.locator === input.failedLocator);
  const name = failed?.accessibleName?.trim() || '';
  if (!failed || !name) {
    return {
      status: 'requires-review',
      reason: 'The failed locator was not matched to one inventoried control with an accessible name.',
      candidates: [],
      applied: false,
    };
  }
  const sameName = onPage.filter((row) => row.accessibleName?.trim() === name);
  if (sameName.length !== 1) {
    return {
      status: 'requires-review',
      reason: `Accessible name "${name}" matched ${sameName.length} controls. Uniqueness failed.`,
      candidates: [],
      applied: false,
    };
  }
  const candidates: SelectorCandidate[] = [];
  const role = roleLocator(failed.elementKind, name);
  if (role && role.locator !== failed.locator) candidates.push(role);
  if (failed.locatorStable && failed.locator && failed.locator !== input.failedLocator) {
    candidates.push({ locator: failed.locator, accessibleName: name, source: 'stable-attribute' });
  }
  if (candidates.length === 0) {
    return {
      status: 'none',
      reason: 'No alternate unique locator was observed. The Page Object is not changed.',
      candidates: [],
      applied: false,
    };
  }
  return {
    status: 'eligible',
    reason: 'One control shares this accessible name. The proposal is not applied.',
    candidates,
    applied: false,
  };
}
