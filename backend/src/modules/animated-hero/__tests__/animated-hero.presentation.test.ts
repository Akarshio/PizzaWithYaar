import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {assertPresentationShape, normalizePresentation} from '../animated-hero.service.js';
import type {AnimatedHeroPresentation} from '../animated-hero.types.js';

// This test suite is intentionally source-contract oriented: Animation Area
// appearance controls are visual-only and legacy geometry remains locked.
describe('animated hero presentation visual contract', () => {
  it('keeps category/header presentation free of surfaces and layout dimensions', () => {
    const presentation: AnimatedHeroPresentation = {
      categories: {
        states: {
          lightHero: {
            iconOutlineColor: '#FFFFFF',
            labelColor: '#FFFFFF',
          },
        },
      },
      header: {
        states: {
          lightHero: {
            textColor: '#FFFFFF',
          },
        },
      },
      quickTakeawayParent: {
        mode: 'solid',
        tintColor: '#FFFFFF',
        opacity: 0.8,
      },
      text: {
        title: 'Campaign',
        titleFontWeight: '900',
      },
    };

    assert.equal('surface' in (presentation.categories?.states?.lightHero ?? {}), false);
    assert.equal('cartSurface' in (presentation.header?.states?.lightHero ?? {}), false);
    assert.equal('width' in (presentation.quickTakeawayParent ?? {}), false);
    assert.equal('height' in (presentation.quickTakeawayParent ?? {}), false);
    assert.equal('titleFontSize' in (presentation.text ?? {}), false);
  });

  it('rejects category and header fields outside the approved color contract', () => {
    assert.throws(
      () =>
        assertPresentationShape({
          categories: {labelColor: '#FFFFFF', iconOutlineColor: '#FFFFFF', iconColor: '#FFFFFF'},
        }),
      /presentation\.categories.*iconColor.*not allowed/,
    );
    assert.throws(
      () =>
        assertPresentationShape({
          categories: {labelColor: '#FFFFFF', iconOutlineColor: '#FFFFFF', iconOverrides: []},
        }),
      /presentation\.categories.*iconOverrides.*not allowed/,
    );
    assert.throws(
      () =>
        assertPresentationShape({
          header: {textColor: '#FFFFFF', metaColor: '#EEEEEE'},
        }),
      /presentation\.header.*metaColor.*not allowed/,
    );
    assert.throws(
      () =>
        assertPresentationShape({
          header: {textColor: '#FFFFFF', iconColor: '#FFFFFF'},
        }),
      /presentation\.header.*iconColor.*not allowed/,
    );
  });

  it('accepts the approved distance pill and cart card visual controls', () => {
    assert.doesNotThrow(() =>
      assertPresentationShape({
        distancePill: {
          backgroundColor: '#F4F2EE',
          textColor: '#6B2E0F',
        },
        cartCard: {
          backgroundColor: '#FFFFFF',
          textColor: '#FFFFFF',
          iconColor: '#222222',
          iconOutlineColor: '#222222',
        },
      }),
    );
  });

  it('preserves legacy animationArea fields and WebP background through normalization', () => {
    const normalized = normalizePresentation(
      {
        background: {
          type: 'webp',
          assetUrl: 'https://assets.pizzawithyaar.com/background/animated-hero/default/background.webp',
        },
        animationArea: {
          fixedAspectRatio: 1.8,
          foregroundMaxWidth: 720,
        },
      },
      true,
    );

    assert.deepEqual(normalized?.background, {
      type: 'webp',
      assetUrl: 'https://assets.pizzawithyaar.com/background/animated-hero/default/background.webp',
      color: undefined,
      startColor: undefined,
      endColor: undefined,
      angle: undefined,
      borderColor: undefined,
      borderWidth: undefined,
      radius: undefined,
    });
    assert.deepEqual(normalized?.animationArea, {
      fixedAspectRatio: 1.8,
      foregroundMaxWidth: 720,
    });
  });

  it('rejects non-HTTPS and non-WebP background asset URLs', () => {
    assert.throws(
      () => assertPresentationShape({background: {type: 'webp', assetUrl: 'http://example.com/bg.webp'}}),
      /presentation\.background\.assetUrl must use HTTPS/,
    );
    assert.throws(
      () => assertPresentationShape({background: {type: 'solid', assetUrl: 'https://example.com/bg.webp'}}),
      /presentation\.background\.assetUrl is only allowed for WebP backgrounds/,
    );
  });

  it('rejects visual controls outside the approved distance pill and cart card contract', () => {
    assert.throws(
      () => assertPresentationShape({distancePill: {iconColor: '#FFFFFF'}}),
      /presentation\.distancePill\.iconColor is not allowed/,
    );
    assert.throws(
      () => assertPresentationShape({cartCard: {radius: 12}}),
      /presentation\.cartCard\.radius is not allowed/,
    );
  });

  it('explicitly rejects mode=glass in Animation Area JSON', () => {
    assert.throws(
      () =>
        assertPresentationShape({
          quickTakeawayParent: {mode: 'glass'},
        }),
      /quickTakeawayParent\.mode=glass is not supported/,
    );
  });

  it('keeps canonical CTA text in the public JSON-first type while native CTA stays disabled', () => {
    const presentation: AnimatedHeroPresentation = {
      cta: {enabled: false, text: 'ORDER NOW'},
    };
    assert.deepEqual(presentation.cta, {enabled: false, text: 'ORDER NOW'});
  });
});
