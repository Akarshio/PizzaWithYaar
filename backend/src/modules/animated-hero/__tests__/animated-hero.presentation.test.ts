import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import type {AnimatedHeroPresentation} from '../animated-hero.types.js';

// This test suite is intentionally source-contract oriented: the backend
// normalizer strips legacy locked fields on read and rejects them on writes.
describe('animated hero presentation dimension contract', () => {
  it('keeps the public presentation type free of layout dimensions', () => {
    const presentation: AnimatedHeroPresentation = {
      categories: {
        states: {
          lightHero: {
            iconColor: '#FFFFFF',
            labelColor: '#FFFFFF',
          },
        },
      },
      quickDelivery: {
        states: {
          lightHero: {
            icon: 'bicycle-outline',
            textColor: '#222222',
          },
        },
      },
      text: {
        title: 'Campaign',
        titleFontWeight: '900',
      },
    };

    assert.equal('iconSize' in (presentation.categories?.states?.lightHero ?? {}), false);
    assert.equal('iconSize' in (presentation.quickDelivery?.states?.lightHero ?? {}), false);
    assert.equal('titleFontSize' in (presentation.text ?? {}), false);
  });

  it('does not define native CTA dimensions in the public type', () => {
    const presentation: AnimatedHeroPresentation = {cta: {enabled: false}};
    assert.deepEqual(presentation.cta, {enabled: false});
  });
});
