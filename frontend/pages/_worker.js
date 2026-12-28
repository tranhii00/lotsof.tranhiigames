// Runs on raymondgame.pages.dev, only for the addresses in _routes.json: hands the account API over to the game's Worker.
// That way the login cookie belongs to the address people play at. Everything else there is plain files.
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/api/account/')) {
      if (!env.API) return Response.json({ enabled: false }); // Not connected: the page then shows no login
      return env.API.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
