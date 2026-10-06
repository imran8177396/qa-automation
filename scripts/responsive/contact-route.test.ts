import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { contactPathsMatch, resolveExpectedContactPath } from './contact-route';

describe('resolveExpectedContactPath', () => {
  it('uses a discovered /contactUs/ route and does not substitute /contact.html', () => {
    const path = resolveExpectedContactPath({
      navigation: [
        {
          to: 'https://www.schiwopakistan.com/contactUs/',
          linkText: 'Contact',
          inScope: true,
        },
      ],
      pages: [
        {
          route: '/contactUs/',
          title: 'Contact Us',
          url: 'https://www.schiwopakistan.com/contactUs/',
        },
      ],
      pageUrl: 'https://www.schiwopakistan.com/',
    });
    assert.equal(path, '/contactUs/');
    assert.notEqual(path, '/contact.html');
    assert.equal(contactPathsMatch('/contactUs', path!), true);
    assert.equal(contactPathsMatch('/contact.html', path!), false);
  });

  it('keeps the live /contactUs/ href when a stale map still says /contact.html', () => {
    const path = resolveExpectedContactPath({
      navigation: [
        {
          to: 'https://www.schiwopakistan.com/contact.html',
          linkText: 'Contact',
          inScope: true,
        },
      ],
      liveHref: '/contactUs/',
      pageUrl: 'https://www.schiwopakistan.com/',
      allowFixtureFallback: false,
    });
    assert.equal(path, '/contactUs/');
    assert.notEqual(path, '/contact.html');
  });

  it('still expects /contact.html on the local fixture when that is the real link', () => {
    const path = resolveExpectedContactPath({
      liveHref: '/contact.html',
      pageUrl: 'http://127.0.0.1:4173/index.html',
      allowFixtureFallback: true,
    });
    assert.equal(path, '/contact.html');
  });

  it('uses a page-map route of /contactUs/ when the title is not Contact', () => {
    const path = resolveExpectedContactPath({
      pages: [{ route: '/contactUs/', title: 'Office', url: 'https://www.schiwopakistan.com/contactUs/' }],
      pageUrl: 'https://www.schiwopakistan.com/',
    });
    assert.equal(path, '/contactUs/');
    assert.notEqual(path, '/contact.html');
  });

  it('does not invent /contact.html for a live site with no contact route', () => {
    const path = resolveExpectedContactPath({
      pages: [{ route: '/', title: 'Home', url: 'https://www.schiwopakistan.com/' }],
      pageUrl: 'https://www.schiwopakistan.com/',
      allowFixtureFallback: false,
    });
    assert.equal(path, null);
  });
});
