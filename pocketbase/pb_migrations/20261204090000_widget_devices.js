migrate(app => {
  const relation = (name, collection) => ({ name, type: 'relation', required: true,
    collectionId: app.findCollectionByNameOrId(collection).id, maxSelect: 1, cascadeDelete: true });
  app.save(new Collection({
    name: 'widget_devices', type: 'base',
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [relation('family', 'families'), relation('user', 'users'), relation('actor', 'family_members'),
      relation('member', 'family_members'), { name: 'personal', type: 'bool' },
      { name: 'paired', type: 'bool' }, { name: 'digest', type: 'text', required: true, hidden: true },
      { name: 'expires', type: 'date', required: true }, { name: 'created', type: 'autodate', onCreate: true }],
    indexes: ['CREATE UNIQUE INDEX idx_widget_digest ON widget_devices (digest)',
      'CREATE INDEX idx_widget_user ON widget_devices (user, family)']
  }));
}, app => app.delete(app.findCollectionByNameOrId('widget_devices')));
