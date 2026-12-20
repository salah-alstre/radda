// Runs before first paint on every page (kept external so the CSP needs no inline scripts):
// applies the saved theme, and in the studio the language last used on the site. Dark is default.
(function () {
  try {
    var d = document.documentElement;
    var studio = /^\/(studio|projects)\//.test(location.pathname);
    if (localStorage.getItem('radda.theme') === 'light') {
      d.dataset.theme = 'light';
      var m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute('content', studio ? '#f5f7f6' : '#f4f7f5');
    }
    if (studio && localStorage.getItem('radda.lang') === 'en') {
      d.lang = 'en';
      d.dir = 'ltr';
    }
  } catch (e) {}
})();
