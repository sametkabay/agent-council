/** Starts fetching the result screen's chunk, so it is there when a run ends. */
export function preloadResultScreen(): void {
  void import("./ResultScreen");
}
