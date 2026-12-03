---
inclusion: fileMatch
fileMatchPattern: "packages/client/src/forge/**"
---

# Sprite Forge rules

- Every pixel is drawn in code, at start-up, from integer hashes. No image files, no clock, no `Math.random`: the same input
  always gives the same pixels.
- Native resolution, whole-number scaling, `nearest` filtering. Finish a sprite with the ink outline pass.
- Use the palette and tokens in `design/`; read `design/art-direction.md` before a new sprite.
- Enemy Ghosts are cyan, tattered, and angry. The Kiro Familiar is white and round with a purple glow. Never let them look alike.
- Original designs only: no film or game characters, no logos, no traced art. Public-domain folklore is fine.
- Motion and particles respect the Spookiness setting and the caps in the realm-v2 design.
- Add or update the hash in `client/test/forge.snapshot.test.ts` for every new or changed sprite, and look at it in the world.
