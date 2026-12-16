(function () {
  try {
    var raw = JSON.parse(localStorage.getItem('syncbeat:v2') || '{}');
    var pref = raw && ['dark', 'light', 'system'].indexOf(raw.theme) !== -1 ? raw.theme : 'dark';
    var dark =
      pref === 'system'
        ? window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
        : pref === 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  } catch (error) {
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.style.colorScheme = 'dark';
  }
})();
