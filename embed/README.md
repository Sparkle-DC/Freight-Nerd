# Embedding FreightNerd tools

## FCL vs LCL Calculator

Paste this into the Daily Logistics article (in WordPress, use a **Custom HTML** block) where the tool should appear, for example under a heading like "Try it with your own quotes".

```html
<iframe
  id="fn-fcl-vs-lcl"
  src="https://freightnerd.com/embed/fcl-vs-lcl?ref=dailylogistic"
  title="FCL vs LCL Calculator by FreightNerd"
  loading="lazy"
  style="width:100%;height:1700px;border:0;display:block;"
></iframe>
<script>
  window.addEventListener('message', function (e) {
    if (e.origin !== 'https://freightnerd.com') return;
    var d = e.data;
    if (!d || d.type !== 'freightnerd:resize' || d.id !== 'fcl-vs-lcl') return;
    var f = document.getElementById('fn-fcl-vs-lcl');
    if (f) f.style.height = d.height + 'px';
  });
</script>
```

How it works:

- The embed page sends its height to the article with `postMessage`. The script above sets the iframe to that height, so there is no inner scrollbar. `1700px` is only the starting height before the first message arrives.
- The script only accepts messages from `https://freightnerd.com`. If you test on a preview domain, change that line.
- `?ref=dailylogistic` shows up in GA4 as part of the page URL (and as the `embed_ref` parameter), so you can count tool use coming from Daily Logistics. Use a different `ref` value for any other site.
- The embed page is `noindex` (and has no AdSense tag), so it doesn't compete with the main tool page in search. It deliberately has no canonical tag: mixing `noindex` with a canonical to another URL sends Google conflicting signals.

## Who can embed

`_headers` sets `Content-Security-Policy: frame-ancestors` for `/embed/*` so only FreightNerd and Daily Logistics can frame it. To allow another site, add its origin to that line.

## Links inside the tool

The guide and video links are set at the top of `assets/fcl-lcl.js` (`GUIDE_URL`, `VIDEO_URL`). Each button is hidden while its URL is empty. `GUIDE_URL` is empty until the Daily Logistics article exists. The video button appears only on the FreightNerd tool page, never in the embed.
