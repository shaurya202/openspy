export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  if (process.env.PUBLIK_SELF_TEST) {
    const [{ writeSync }, { selfTest }] = await Promise.all([
      import("node:fs"),
      import("./lib/publik"),
    ]);
    const result = await selfTest();
    writeSync(1, `${result.line}\n`);
    process.exit(result.ok ? 0 : 1);
  }
}
