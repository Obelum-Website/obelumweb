/* Old page addresses (buy, agents) forward to the renamed pages, keeping ?query and #section.
   On obelum.ae the server does this already (.htaccess); this covers the GitHub Pages preview. */
(function () {
  var map = { buy: 'projects', agents: 'career' };
  var name = (location.pathname.split('/').pop() || '').replace(/\.html$/, '');
  if (map[name]) location.replace(map[name] + location.search + location.hash);
})();
