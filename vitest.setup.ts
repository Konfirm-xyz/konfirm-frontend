// Referenced by vitest.config.ts's setupFiles but never committed — without
// it, `vitest run` fails to even load (ERR_MODULE_NOT_FOUND on jsdom/
// missing file), which is why CI's required `test` check is currently red
// on main (confirmed via `gh run list`). Extends vitest's `expect` with
// jest-dom matchers (toBeInTheDocument, etc.) for component tests.
import "@testing-library/jest-dom/vitest";
