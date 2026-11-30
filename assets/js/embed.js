/* Embed mode for map.html (30 Nov 2026): opened as map?embed=1 inside the Brkeroo CRM
   (crm.obelum.ae), the site header and menus are hidden and the map fills the frame.
   Loaded in <head> without defer so the header never flashes. */
if (/[?&]embed=1(&|$)/.test(location.search)) document.documentElement.classList.add('is-embed');
