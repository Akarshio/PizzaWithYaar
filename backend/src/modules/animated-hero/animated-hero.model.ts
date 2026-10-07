import mongoose, {Schema} from 'mongoose';
import type {AnimatedHeroPresentation} from './animated-hero.types.js';

export const ANIMATED_HERO_MEDIA_TYPES = [
  'lottie-json',
  'dotlottie',
  'gif',
  'png',
  'mp4',
] as const;

export type AnimatedHeroMediaType =
  (typeof ANIMATED_HERO_MEDIA_TYPES)[number];

export interface AnimatedHeroRecord {
  id: string;
  name: string;
  enabled: boolean;
  mediaType?: AnimatedHeroMediaType;
  contentType?: string;
  assetKey?: string;
  startsAt?: string;
  endsAt?: string;
  priority: number;
  presentation?: AnimatedHeroPresentation;
  createdAt?: Date;
  updatedAt?: Date;
}

const animatedHeroSchema = new Schema<AnimatedHeroRecord>(
  {
    id: {type: String, required: true, unique: true, index: true, trim: true},
    name: {type: String, required: true, trim: true},
    enabled: {type: Boolean, default: false},
    mediaType: {
      type: String,
      enum: ANIMATED_HERO_MEDIA_TYPES,
    },
    contentType: {type: String, trim: true},
    assetKey: {type: String, trim: true},
    startsAt: {type: String},
    endsAt: {type: String},
    priority: {type: Number, default: 0},
    presentation: {type: Schema.Types.Mixed, default: undefined},
  },
  {timestamps: true},
);

const AnimatedHeroModel =
  mongoose.models.AnimatedHero ||
  mongoose.model<AnimatedHeroRecord>('AnimatedHero', animatedHeroSchema);

export default AnimatedHeroModel;
