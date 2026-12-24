// 试用版：设了 PD_TRIAL_KEY 就要带 ?k=密码 打开一次（之后记在 cookie 里）；设了 PD_TRIAL_PROJECT 就只能看这个产品。都没设 = 正常开发版，不拦
import { NextResponse, type NextRequest } from "next/server";
import { TRIAL_COOKIE, trialAllowed, trialHome } from "@/lib/trial-path";

const DENIED = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ProductDrama AI 试用版</title><body style="font-family:system-ui;background:#0a0a0a;color:#e5e5e5;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h1 style="font-size:20px">请用完整的试用链接打开</h1><p style="color:#a3a3a3">链接最后那串密码不能少。找发链接给你的人再要一次。</p></div>`;

export function middleware(req: NextRequest) {
  const key = process.env.PD_TRIAL_KEY;
  const project = process.env.PD_TRIAL_PROJECT;
  if (!key && !project) return NextResponse.next();
  const url = req.nextUrl;
  if (key) {
    if (url.searchParams.get("k") === key) {
      const to = url.clone();
      to.searchParams.delete("k");
      if (project && !trialAllowed(to.pathname, project)) to.pathname = trialHome();
      const res = NextResponse.redirect(to);
      res.cookies.set(TRIAL_COOKIE, key, { httpOnly: true, sameSite: "lax", secure: req.headers.get("x-forwarded-proto") === "https", maxAge: 90 * 24 * 3600, path: "/" });
      return res;
    }
    if (req.cookies.get(TRIAL_COOKIE)?.value !== key) return new NextResponse(DENIED, { status: 401, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  if (project && !trialAllowed(url.pathname, project)) {
    if (url.pathname.startsWith("/api/") || req.method !== "GET") return new NextResponse("Not found", { status: 404 });
    const to = url.clone();
    to.pathname = trialHome();
    to.search = "";
    return NextResponse.redirect(to);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/|favicon\\.ico$|pd-cjk-sc\\.otf$|pd-cjk-sc-OFL\\.txt$|api/novice-product/?$).*)"] };
