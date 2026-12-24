import { lazyScreen } from '../lib/lazyScreen'

// The full-screen stories carry the share renderer and the video recorder with them.
// They are opened a few times a year: fetched when a banner offers one, never at launch.
export const YearRecapStory = lazyScreen(() => import('./year/YearRecapStory').then((m) => ({ default: m.YearRecapStory })))
export const RecapStory = lazyScreen(() => import('./MonthlyRecap').then((m) => ({ default: m.RecapStory })))
