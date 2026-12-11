import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadRemediationConfig, parseRemediationConfig, remediationFor } from './remediation';

const config = loadRemediationConfig();

describe('remediation config', () => {
  it('maps the documented rules to one concrete fix line', () => {
    const csp = remediationFor({ rule: 'content-security-policy', area: 'Security', description: '' }, config);
    assert.equal(csp.severity, 'High');
    assert.match(csp.fix ?? '', /Content-Security-Policy response header/);

    const contrast = remediationFor({ rule: 'axe:color-contrast', area: 'Accessibility', description: '' }, config);
    assert.match(contrast.fix ?? '', /4\.5:1/);

    const linkName = remediationFor({ rule: 'axe:link-name', area: 'Accessibility', description: '' }, config);
    assert.match(linkName.fix ?? '', /visible link text or an aria-label/);
  });

  it('matches a message pattern when the defect has no rule', () => {
    const rel = remediationFor(
      { rule: null, area: 'Functional / Cross-Browser', description: '/ [non-footer #0] href="x": rel must include noopener' },
      config
    );
    assert.equal(rel.ruleKey, 'external-link-rel');
    assert.match(rel.fix ?? '', /noopener noreferrer/);
  });

  it('gives no fix for an unmapped rule, but still a High/Medium/Low severity from the area default', () => {
    const unknown = remediationFor({ rule: 'some-new-rule', area: 'Visual', description: 'TimeoutError' }, config);
    assert.equal(unknown.fix, null);
    assert.equal(unknown.ruleKey, null);
    assert.equal(unknown.severity, 'Low');
    const noArea = remediationFor({ rule: null, area: 'Somewhere else', description: 'x' }, config);
    assert.equal(noArea.severity, 'Medium');
  });

  it('rejects any severity other than High, Medium, or Low', () => {
    assert.throws(
      () => parseRemediationConfig({ rules: { x: { severity: 'Unclassified', fix: 'y' } }, areaDefaults: { default: 'Low' } }),
      /High, Medium, or Low/
    );
    assert.throws(() => parseRemediationConfig({ rules: {}, areaDefaults: { default: 'Critical' } }), /High, Medium, or Low/);
    assert.throws(() => parseRemediationConfig({ rules: { x: { severity: 'High', fix: '' } }, areaDefaults: { default: 'Low' } }));
  });
});
