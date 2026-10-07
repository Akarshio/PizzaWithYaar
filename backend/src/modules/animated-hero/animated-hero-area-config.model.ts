import mongoose, {Schema} from 'mongoose';
import type {AnimatedHeroPresentation} from './animated-hero.types.js';

export interface AnimatedHeroAreaConfigRecord {
  key: 'default';
  presentation?: AnimatedHeroPresentation;
  createdAt?: Date;
  updatedAt?: Date;
}

const schema = new Schema<AnimatedHeroAreaConfigRecord>(
  {
    key: {type: String, required: true, unique: true, default: 'default'},
    presentation: {type: Schema.Types.Mixed, default: undefined},
  },
  {timestamps: true},
);

const AnimatedHeroAreaConfigModel =
  mongoose.models.AnimatedHeroAreaConfig ||
  mongoose.model<AnimatedHeroAreaConfigRecord>('AnimatedHeroAreaConfig', schema);

export default AnimatedHeroAreaConfigModel;
