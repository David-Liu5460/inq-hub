// Run from order-chat. Only publish the two vetted, hashed assets referenced by the SPA.
// Keep the API base local to the browser origin. Never upload the entry page or .env.
const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");
const { parseEnv } = require("node:util");
const qiniu = require("qiniu");
const cdn = "https://cdn.topfar-battery.com";
const origin = "https://order-chat.com";
async function main() {
  const base = path.resolve(process.argv[2]);
  const output = path.resolve(process.argv[3]);
  const env = parseEnv(fs.readFileSync(".env-translate", "utf8"));
  const {
    QINIU_ACCESS_KEY: ak,
    QINIU_SECRET_KEY: sk,
    QINIU_BUCKET: bucket,
  } = env;
  if (!ak || !sk || bucket !== "hotway-assets" || env.QINIU_DOMAIN !== cdn)
    throw Error("Unexpected CDN configuration");
  let html = fs.readFileSync(path.join(base, "index.html"), "utf8");
  const assets = [
    ...html.matchAll(
      /crossorigin (src|href)="\/order-chat\/assets\/(index-[\w-]+\.(js|css))"/g,
    ),
  ];
  if (assets.length !== 2 || new Set(assets.map((a) => a[3])).size !== 2)
    throw Error("Review build asset names");
  const mac = new qiniu.auth.digest.Mac(ak, sk);
  const uploader = new qiniu.form_up.FormUploader(
    new qiniu.conf.Config({ useHttpsDomain: true }),
  );
  for (const [tag, attr, file, type] of assets) {
    const data = fs.readFileSync(path.join(base, "assets", file));
    for (const [name, v] of Object.entries(env))
      if (
        v.length >= 8 &&
        /PASSWORD|SECRET|ACCESS_KEY|API_KEY|TOKEN/.test(name) &&
        data.includes(v)
      )
        throw Error("Secret found, upload blocked");
    const hash = crypto.createHash("sha384").update(data).digest();
    const key =
      "order-chat/assets/" + hash.toString("hex").slice(0, 16) + "/" + file;
    const extra = new qiniu.form_up.PutExtra();
    extra.mimeType = type === "js" ? "application/javascript" : "text/css";
    const token = new qiniu.rs.PutPolicy({
      scope: bucket + ":" + key,
      insertOnly: 1,
      expires: 300,
    }).uploadToken(mac);
    await new Promise((ok, fail) =>
      uploader.put(token, key, data, extra, (err, body, info) => {
        if (err || ![200, 614].includes(info?.statusCode))
          return fail(
            Error(
              "Upload failed " + (info?.statusCode || err?.code || "network"),
            ),
          );
        console.log("object", key, info.statusCode);
        ok();
      }),
    );
    const url = cdn + "/" + key;
    const r = await fetch(url, {
      headers: { Origin: origin },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    const cors = r.headers.get("access-control-allow-origin");
    const mime = r.headers.get("content-type") || "";
    if (
      r.status !== 200 ||
      !["*", origin].includes(cors) ||
      !(type === "js" ? /javascript/ : /text\/css/).test(mime) ||
      !data.equals(Buffer.from(await r.arrayBuffer()))
    )
      throw Error(
        "CDN verification failed " + [file, r.status, cors, mime].join(" "),
      );
    html = html.replace(
      tag,
      'crossorigin="anonymous" integrity="sha384-' +
        hash.toString("base64") +
        '" ' +
        attr +
        '="' +
        url +
        '"',
    );
  }
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, "index.html"), html);
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
