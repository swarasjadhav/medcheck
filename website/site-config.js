// MedCheck website links. This is the only file to change when the store listings go live.
// Leave a store link empty ("") and its button shows "Coming soon".
window.MEDCHECK_LINKS = {
  webApp: "https://medcheck-steel.vercel.app",
  appStore: "", // for example "https://apps.apple.com/app/medcheck/id0000000000"
  googlePlay: "", // for example "https://play.google.com/store/apps/details?id=io.github.swarasjadhav.medcheck"
};

// Turns each <a data-link="..."> into a live link, or a "Coming soon" label when the link is empty.
document.querySelectorAll("a[data-link]").forEach(function (a) {
  var url = window.MEDCHECK_LINKS[a.getAttribute("data-link")];
  var soon = a.querySelector(".soon");
  if (url) {
    a.href = url;
    a.removeAttribute("aria-disabled");
    a.classList.remove("disabled");
    if (soon) soon.textContent = a.getAttribute("data-live-text") || "";
  }
});
