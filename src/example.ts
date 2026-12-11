export const example = {
  templateName: 'example_template',
  namespaceId: 'example_namespace',
  attachedBot: 'ExampleBot',
  botNumber: '000000000000',
  userNumber: '@event{unitary_event._tenant.contact.phone}',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: '@event{unitary_event._tenant.object.field}' },
        { type: 'text', text: '@event{unitary_event._tenant.object.label}' },
      ],
    },
    {
      type: 'button',
      buttonIndex: 0,
      buttonSubtype: 'quick_reply',
      parameters: [{ type: 'payload', payload: 'Resposta de exemplo' }],
    },
  ],
};

export const exampleJson = JSON.stringify(example, null, 2);
