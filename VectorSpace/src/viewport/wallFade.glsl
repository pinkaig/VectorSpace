/**
 * @file       wallFade.glsl
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      Calculates wall fading based on camera position, allowing
 *             obstructing walls and nearby structures to become transparent
 *             while keeping floors visible.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/

// To change how the fade looks, edit the values at the top of wallFade.ts, not here.
//
// If the room disappears after editing this file: open the browser console (F12) to see the error.
// If doors stop fading with their walls: make fadeAt in wallFade.ts match wallFadeAlong here.

// Set by wallFade.ts
uniform vec3 uWallFadeCenter;     // middle of the room
uniform vec3 uWallFadeHalf;       // half the room size
uniform float uWallFadeOn;        // 0 = off (Walk, Play), 1 = on (editor)
uniform float uWallFadeOpacity;   // FADED_OPACITY
uniform float uWallFadeRamp;      // FADE_RAMP
uniform float uWallFadeCutDepth;  // CUT_DEPTH
uniform float uWallFadeCutShare;  // CUT_SHARE

// This pixel: where it is, and which way its surface faces
varying vec3 vWallFadePos;
varying vec3 vWallFadeNormal;

// How faded a pixel is along one direction (x or z): 0 = solid, 1 = faded.
// It fades when the camera is past the wall on that side and the pixel is close to that wall.
float wallFadeAlong(float at, float centre, float reach, float eye) {
  float side = sign(eye - centre);                // which side the camera is on
  float edge = centre + side * reach;             // the wall on that side
  float past = side * (eye - edge);               // how far the camera is past the wall
  float inside = side * (edge - at);              // how far the pixel is inside the wall
  float depth = min(uWallFadeCutDepth, reach * 2.0 * uWallFadeCutShare);
  return smoothstep(0.0, uWallFadeRamp, past) * step(inside, depth);
}

// How faded this pixel is: 0 = solid, 1 = faded.
float wallFadeAmount() {
  // The floor never fades (a flat surface in the bottom quarter of the room).
  if (abs(normalize(vWallFadeNormal).y) > 0.5 && vWallFadePos.y < uWallFadeCenter.y - uWallFadeHalf.y * 0.5) return 0.0;
  float alongX = wallFadeAlong(vWallFadePos.x, uWallFadeCenter.x, uWallFadeHalf.x, cameraPosition.x);
  float alongZ = wallFadeAlong(vWallFadePos.z, uWallFadeCenter.z, uWallFadeHalf.z, cameraPosition.z);
  return max(alongX, alongZ) * uWallFadeOn;
}
