# Unit Test Tier

Unit tests live here. They test pure logic modules in isolation.

- Unit tests MAY import from `src/` (they are internal, never used as task verifiers).
- They should be the default tier for any behavior that can be proven without HTTP or a browser.
- See `mission-control/testing-guidelines.md` for full tier definitions.
