import { test } from "node:test";
import assert from "node:assert/strict";
import { paths, channels, menus, routeFor, readRoute } from "../src/routes.ts";
import { readFileSync } from "node:fs";

test("every navigation leaf has a distinct, reloadable route", () => {
  const src = readFileSync(
    new URL("../src/workspace.tsx", import.meta.url),
    "utf8",
  );
  const nav = src.slice(
    src.indexOf("const modules:"),
    src.indexOf("const label"),
  );
  const leaves = Array.from(
    nav.matchAll(/\[\s*"([^"]+)",\s*\w+(?:,\s*"([^"]+)")?/g),
    (m) => (m[2] || m[1]).split(" "),
  ).flat();
  assert.deepEqual(new Set([...leaves, "数字成员"]), new Set(paths.keys()));
  assert.equal(new Set(paths.values()).size, paths.size);
  for (const name of paths.keys()) {
    const r = routeFor(name);
    assert.equal(readRoute(r.hash).active, name);
    if (r.page === "聊天" && name !== "沟通") continue;
    for (const sub of menus[r.page]) {
      const item = routeFor(name, { sub });
      assert.equal(readRoute(item.hash).sub, sub);
    }
  }
});
test("home, mail and WhatsApp support direct links", () => {
  assert.equal(readRoute("").hash, "#/dashBoard");
  assert.equal(readRoute("#/mail_home").active, "邮件");
  assert.equal(
    readRoute("", "?whatsapp=1").hash,
    "#/communication/whatsapp_chat",
  );
  assert.equal(routeFor("WhatsApp").params.tab, "wa");
  assert.equal(routeFor("沟通", { whatsapp: true }).params.tab, "whatsapp");
  for (const [tab] of channels)
    assert.equal(readRoute(routeFor("沟通", { tab }).hash).params.tab, tab);
});
test("unknown routes and untrusted parameters do not trigger actions or leak contacts", () => {
  for (const hash of ["#/__proto__", "#/not_found", "#/constructor", "#/%ZZ"])
    assert.equal(readRoute(hash).active, "工作台");
  assert.equal(readRoute("#/management/contacts?sub=操作日志").sub, "客户列表");
  const r = routeFor("WhatsApp", { phone: "12345678", adding: true });
  assert.equal(r.hash, "#/communication/whatsapp_chat");
  assert.deepEqual(readRoute(r.hash + "?adding=1&phone=12345678").params, {
    tab: "wa",
  });
  assert.equal(
    routeFor("触点联系人管理", { focus: "张先生" }).hash,
    "#/management/contacts",
  );
});
