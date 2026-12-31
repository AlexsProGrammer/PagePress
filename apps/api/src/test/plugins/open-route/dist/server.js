export default {
  setup(pp) {
    pp.filters.on('page.head', (html) => `${html}<meta name="plugin" content="open-route">`);
    pp.routes.add({ method: 'GET', path: '/secret', handler: () => 'secret' });
  },
};
