import type { IntroStyle } from "@/server/settings";

const DURATION_MS = { quick: 1000, normal: 1600, slow: 2400 } as const;

/**
 * Decides before first paint whether the opening animation plays, so it never flashes or blocks:
 * - plays once per visit (sessionStorage) or on every full load, per the owner's choice;
 * - ?intro=preview always plays it (used by the admin's Preview link);
 * - skipped for "reduce motion", and if this script can't run (CSS hides the overlay by default);
 * - a tap, click or key press skips it (on "click", so the tap never lands on a link under the overlay).
 */
export function introScript(enabled: boolean, frequency: "session" | "always", ms: number) {
  return `(function(){var d=document.documentElement;try{var q=new URLSearchParams(location.search).get("intro"),k="ob-intro";
var show=q==="preview"||(${enabled ? "true" : "false"}&&${frequency === "always" ? "true" : 'sessionStorage.getItem(k)!=="1"'});
if(q!=="preview"&&matchMedia("(prefers-reduced-motion: reduce)").matches)show=false;
if(!show){d.dataset.intro="off";return}
try{sessionStorage.setItem(k,"1")}catch(e){}
d.style.setProperty("--intro-t","${ms}ms");d.dataset.intro="on";
var t1=setTimeout(function(){d.dataset.intro="leaving"},${Math.round(ms * 0.6)}),t2=setTimeout(done,${ms + 80});
function done(){clearTimeout(t1);clearTimeout(t2);d.dataset.intro="done";removeEventListener("click",done,true);removeEventListener("keydown",done)}
addEventListener("click",done,true);addEventListener("keydown",done);
}catch(e){d.dataset.intro="off"}})()`;
}

/** Full-screen opening animation in the store's colours (see globals.css → "Opening animation"). */
export function SiteIntro({ enabled, nonce, style, speed, frequency, title, subtitle, logoUrl }: { enabled: boolean; nonce?: string; style: IntroStyle; speed: keyof typeof DURATION_MS; frequency: "session" | "always"; title: string; subtitle: string; logoUrl: string | null }) {
  return (
    <>
      {/* Runs before the overlay below is parsed, so the decision is made before anything paints. */}
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: introScript(enabled, frequency, DURATION_MS[speed]) }} />
      <div className="site-intro" data-style={style} aria-hidden="true">
        <div className="site-intro__panel site-intro__panel--a" />
        <div className="site-intro__panel site-intro__panel--b" />
        <div className="site-intro__mark">
          {/* eslint-disable-next-line @next/next/no-img-element -- must render without JS and before hydration */}
          {logoUrl && <img src={logoUrl} alt="" width={72} height={72} className="site-intro__logo" />}
          <p className="site-intro__title">{title}</p>
          {subtitle && <p className="site-intro__sub">{subtitle}</p>}
          <span className="site-intro__bar" />
        </div>
      </div>
    </>
  );
}
