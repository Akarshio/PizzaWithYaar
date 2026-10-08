import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {assertPresentationShape} from '../animated-hero.service.js';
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

  it('accepts the approved Animation Area ratio and tablet foreground max width', () => {
    assert.doesNotThrow(() =>
      assertPresentationShape({
        animationArea: {
          fixedAspectRatio: 2.4,
          foregroundMaxWidth: 720,
        },
      }),
    );
  });

  it('rejects Animation Area geometry controls outside the approved contract', () => {
    assert.throws(
      () => assertPresentationShape({animationArea: {width: 320}}),
      /presentation\.animationArea\.width is not allowed/,
    );
    assert.throws(
      () => assertPresentationShape({animationArea: {fixedAspectRatio: 0.5}}),
      /presentation\.animationArea\.fixedAspectRatio must be between 1 and 5/,
    );
    assert.throws(
      () => assertPresentationShape({animationArea: {foregroundMaxWidth: 100}}),
      /presentation\.animationArea\.foregroundMaxWidth must be between 200 and 2000/,
    );
  });

  it('keeps canonical CTA text in the public JSON-first type while native CTA stays disabled', () => {
    const presentation: AnimatedHeroPresentation = {
      cta: {enabled: false, text: 'ORDER NOW'},
    };
    assert.deepEqual(presentation.cta, {enabled: false, text: 'ORDER NOW'});
  });
});
