import type { ImageSourcePropType } from 'react-native'
import type { BotMascotId } from '../../../src/shared/bot-avatar'

// The desktop's mascot pictures at 256 px, like their rims: mobile draws them at most 88 pt, so desktop's 512 px set
// would only add page bytes. Literal paths, which the bundler follows; read on use, so code that never draws a bot
// never loads one.
const mascotAssets: Record<BotMascotId, () => ImageSourcePropType> = {
  A1: () => require('../../assets/bot-mascots/A1.webp'),
  B1: () => require('../../assets/bot-mascots/B1.webp'),
  D1: () => require('../../assets/bot-mascots/D1.webp'),
  E1: () => require('../../assets/bot-mascots/E1.webp'),
  F1: () => require('../../assets/bot-mascots/F1.webp'),
  G1: () => require('../../assets/bot-mascots/G1.webp'),
  H1: () => require('../../assets/bot-mascots/H1.webp'),
  H2: () => require('../../assets/bot-mascots/H2.webp'),
  I1: () => require('../../assets/bot-mascots/I1.webp'),
  J1: () => require('../../assets/bot-mascots/J1.webp'),
  K2: () => require('../../assets/bot-mascots/K2.webp'),
  L2: () => require('../../assets/bot-mascots/L2.webp'),
  M1: () => require('../../assets/bot-mascots/M1.webp'),
  N1: () => require('../../assets/bot-mascots/N1.webp'),
  O1: () => require('../../assets/bot-mascots/O1.webp'),
  P3: () => require('../../assets/bot-mascots/P3.webp'),
  Q1: () => require('../../assets/bot-mascots/Q1.webp'),
  R3: () => require('../../assets/bot-mascots/R3.webp'),
  S2: () => require('../../assets/bot-mascots/S2.webp'),
  T1: () => require('../../assets/bot-mascots/T1.webp')
}

/** The mascot's light rim alone, drawn under it on a dark tile so a dark mascot doesn't sink into it. */
const mascotRimAssets: Record<BotMascotId, () => ImageSourcePropType> = {
  A1: () => require('../../../src/shared/bot-mascots/A1-rim.webp'),
  B1: () => require('../../../src/shared/bot-mascots/B1-rim.webp'),
  D1: () => require('../../../src/shared/bot-mascots/D1-rim.webp'),
  E1: () => require('../../../src/shared/bot-mascots/E1-rim.webp'),
  F1: () => require('../../../src/shared/bot-mascots/F1-rim.webp'),
  G1: () => require('../../../src/shared/bot-mascots/G1-rim.webp'),
  H1: () => require('../../../src/shared/bot-mascots/H1-rim.webp'),
  H2: () => require('../../../src/shared/bot-mascots/H2-rim.webp'),
  I1: () => require('../../../src/shared/bot-mascots/I1-rim.webp'),
  J1: () => require('../../../src/shared/bot-mascots/J1-rim.webp'),
  K2: () => require('../../../src/shared/bot-mascots/K2-rim.webp'),
  L2: () => require('../../../src/shared/bot-mascots/L2-rim.webp'),
  M1: () => require('../../../src/shared/bot-mascots/M1-rim.webp'),
  N1: () => require('../../../src/shared/bot-mascots/N1-rim.webp'),
  O1: () => require('../../../src/shared/bot-mascots/O1-rim.webp'),
  P3: () => require('../../../src/shared/bot-mascots/P3-rim.webp'),
  Q1: () => require('../../../src/shared/bot-mascots/Q1-rim.webp'),
  R3: () => require('../../../src/shared/bot-mascots/R3-rim.webp'),
  S2: () => require('../../../src/shared/bot-mascots/S2-rim.webp'),
  T1: () => require('../../../src/shared/bot-mascots/T1-rim.webp')
}

export function mobileBotMascotAsset(id: BotMascotId): ImageSourcePropType {
  return mascotAssets[id]()
}

export function mobileBotMascotRimAsset(id: BotMascotId): ImageSourcePropType {
  return mascotRimAssets[id]()
}
