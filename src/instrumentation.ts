export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  if (process.env.PUBLIK_SELF_TEST) {
    const { selfTest } = await import("./lib/publik");
    const result = await selfTest();
    console.log(result.line);
  }
}
