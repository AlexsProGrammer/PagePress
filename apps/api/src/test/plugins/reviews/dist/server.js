export default {
  setup(pp) {
    const shop = pp.services.get('shop');
    pp.routes.add({ method: 'GET', path: '/currency', public: true, handler: () => shop.currency });
  },
};
