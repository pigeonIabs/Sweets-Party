// Exit codes are shared with development/windows/GameWindow.cs. Retry
// the environment once per failure type, never loop on a managed PC.
export async function runGameWindow(
  software: boolean,
  run: (software: boolean) => Promise<number | null>,
  install: () => Promise<void>,
) {
  let repaired = false;
  for (;;) {
    const code = await run(software);
    if (code === 0) return;
    if (code === 42 && !repaired) {
      repaired = true;
      await install();
    } else if (code === 43 && !software) {
      console.log("Hardware graphics unavailable. Retrying 3D with Windows software rendering.");
      software = true;
    } else {
      throw new Error(`The game window stopped with exit code ${code ?? "unknown"}.`);
    }
  }
}
