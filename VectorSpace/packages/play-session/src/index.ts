/**
 * @file        index.ts
 * @author      Sherman Goh Wee Hao
 * @brief       Public entry point for the play-session package (Play's scene manager).
 *
 * The package's only entry point: package.json declares `"exports": "./src/index.ts"`,
 * so anything consumers need is re-exported here.
 */
export type { PlayCommand, PlayLoadError, PlayPhase, PlaySession, PlayStep } from './playSession'
export { goTo, IDLE_SESSION, partFailed, partReady, shownSceneId, start, stop } from './playSession'
