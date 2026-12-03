// Testing Library's default wait is 1s. On a busy CI runner that is often too short.
import { configure } from "@testing-library/dom";

if (process.env.CI) {
  configure({ asyncUtilTimeout: 5_000 });
}
