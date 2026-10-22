import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planIntelligenceStrategy } from './strategy';
import type { ClassifiedElement, ClassifiedPage } from './types';

function classified(overrides: Partial<ClassifiedPage> = {}): ClassifiedPage {
  return {
    url: 'https://example.test/',
    route: '/',
    kind: 'home',
    access: 'public',
    evidence: ['route is /'],
    title: 'Home',
    status: 200,
    ...overrides,
  };
}

describe('planIntelligenceStrategy', () => {
  it('plans existing suites for a loaded home page and does not invent APIs', () => {
    const plan = planIntelligenceStrategy([classified()], [], '2026-10-09T00:00:00.000Z');
    assert.ok(plan.plannedCount > 0);
    assert.ok(plan.items.every((row) => row.npmScript === null || row.npmScript.startsWith('npm run test:')));
    assert.ok(!plan.items.some((row) => /postman|invent/i.test(row.reason) && row.suite === 'api'));
    assert.ok(!plan.items.some((row) => row.suite === 'api'));
  });

  it('blocks every suite on a gated page', () => {
    const plan = planIntelligenceStrategy([classified({ kind: 'gated', url: 'https://example.test/app' })], []);
    assert.ok(plan.items.every((row) => row.action === 'BLOCKED'));
    assert.ok(plan.items.every((row) => /credentials/i.test(row.reason)));
  });

  it('marks destructive elements NOT_TESTED', () => {
    const el: ClassifiedElement = {
      elementId: 'btn-delete',
      page: 'https://example.test/',
      type: 'button',
      risk: 'destructive',
      visible: true,
      interactive: true,
      locatorStable: true,
    };
    const plan = planIntelligenceStrategy([classified()], [el]);
    const row = plan.items.find((item) => item.destructive);
    assert.ok(row);
    assert.equal(row?.action, 'NOT_TESTED');
    assert.match(row?.reason ?? '', /destructive/i);
  });

  it('does not assign SEO/content strategy to autoindex pages', () => {
    const plan = planIntelligenceStrategy([classified({ kind: 'autoindex' })], []);
    const seo = plan.items.find((row) => row.suite === 'seo');
    const content = plan.items.find((row) => row.suite === 'content');
    assert.equal(seo?.action, 'NOT_APPLICABLE');
    assert.equal(content?.action, 'NOT_APPLICABLE');
  });
});
