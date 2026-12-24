/**
 * What the Python of an environment does as JupyterLab, for tests: it takes the arguments, says what jupyter_server says of
 * itself (its file in the runtime folder) and answers with a page that names the file, to who has the key. It ends when its
 * standard input closes, as the real one is made to.
 */
export const FAKE_LAB = `
const option = (key) => process.argv.find((arg) => arg.startsWith("--ServerApp." + key + "=")).split("=")[1];
const server = require("node:http").createServer((request, response) => {
  const url = new URL(request.url, "http://lab");
  const known = url.searchParams.get("token") === process.env.JUPYTER_TOKEN;
  response.writeHead(known ? 200 : 403, { "Content-Type": "text/plain; charset=utf-8" });
  response.end(known ? "JupyterLab " + decodeURIComponent(url.pathname) + " of " + option("root_dir") : "refused");
});
server.listen(Number(option("port")), option("ip"), () =>
  require("node:fs").writeFileSync(
    process.env.JUPYTER_RUNTIME_DIR + "/jpserver-" + process.pid + ".json",
    JSON.stringify({ port: server.address().port, base_url: "/", pid: process.pid }),
  ));
process.stdin.resume().on("end", () => process.exit(0));
`;
