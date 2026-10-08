import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import AnimatedHeroAreaConfigModel from '../animated-hero-area-config.model.js';
import {
  assertPresentationShape,
  commitAnimationAreaBackgroundUpload,
  createAnimationAreaBackgroundUpload,
  updateAnimatedHeroAreaConfig,
} from '../animated-hero.service.js';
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


  it('accepts responsive Animation Area geometry and independent background media types', () => {
    assert.doesNotThrow(() =>
      assertPresentationShape({
        animationArea: {fixedAspectRatio: 1.7777, foregroundMaxWidth: 640, background: {type: 'solid', color: '#112233'}},
      }),
    );
    assert.throws(
      () => assertPresentationShape({animationArea: {fixedAspectRatio: 0.5}}),
      /animationArea\.fixedAspectRatio must be between 1 and 5/,
    );
    assert.throws(
      () => assertPresentationShape({animationArea: {foregroundMaxWidth: 100}}),
      /animationArea\.foregroundMaxWidth must be between 200 and 2000/,
    );
  });

  it('round-trips animationArea.background through area config save/response normalization', async () => {
    const model = AnimatedHeroAreaConfigModel as any;
    const originalFindOneAndUpdate = model.findOneAndUpdate;
    const background = {
      type: 'png',
      assetUrl: 'https://assets.pizzawithyaar.com/animation-area-bg.png',
    };

    model.findOneAndUpdate = (_filter: unknown, update: any) => ({
      lean: async () => ({
        key: 'default',
        presentation: update.$set.presentation,
      }),
    });

    try {
      const result = await updateAnimatedHeroAreaConfig({
        animationArea: {background},
      });

      assert.equal(result.presentation?.animationArea?.background?.type, 'png');
      assert.equal(result.presentation?.animationArea?.background?.assetUrl, background.assetUrl);
    } finally {
      model.findOneAndUpdate = originalFindOneAndUpdate;
    }
  });

  it('restricts Animation Area background upload presigning to PNG', async () => {
    await assert.rejects(
      () => createAnimationAreaBackgroundUpload('image/webp'),
      /Animation Area background upload must be a static PNG/,
    );
  });

  it('rejects Animation Area background commits outside the dedicated PNG asset prefix', async () => {
    await assert.rejects(
      () => commitAnimationAreaBackgroundUpload('gif/animated-hero/area-config/test.gif'),
      /Invalid Animation Area background asset key/,
    );
  });

  it('rejects unsupported Animation Area background modes and invalid media URLs', () => {
    assert.throws(
      () =>
        assertPresentationShape({
          animationArea: {background: {type: 'mp4', assetUrl: 'https://assets.pizzawithyaar.com/a.mp4'}},
        }),
      /animationArea\.background\.type.*one of/,
    );
    assert.throws(
      () =>
        assertPresentationShape({
          animationArea: {background: {type: 'png', assetUrl: 'http://example.com/bg.png'}},
        }),
      /animationArea\.background\.assetUrl.*HTTPS/,
    );
    assert.throws(
      () =>
        assertPresentationShape({
          animationArea: {background: {type: 'png'}},
        }),
      /animationArea\.background\.assetUrl is required/,
    );
  });

  it('keeps canonical CTA text in the public JSON-first type while native CTA stays disabled', () => {
    const presentation: AnimatedHeroPresentation = {
      cta: {enabled: false, text: 'ORDER NOW'},
    };
    assert.deepEqual(presentation.cta, {enabled: false, text: 'ORDER NOW'});
  });
});
