export const INTEGRATION_ID = 'jev.browser.v1';
const id = { type: 'string', minLength: 1, maxLength: 80, pattern: '^[A-Za-z0-9-]+$' };
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const named = (name, displayName, description, body = object({})) => ({
  name,
  displayName,
  description,
  effect: 'write',
  inputSchemaJson: JSON.stringify(object({ requestId: id, body })),
  outputSchemaJson: JSON.stringify({ type: 'object', additionalProperties: true }),
  supportsCancel: /** @type {const} */ (false),
  retryPolicy: /** @type {const} */ ('none'),
});
export const commandDescriptors = [
  named(
    'start',
    'Open a browser task',
    'Start an explicit URL and goal in this PC App’s dedicated Chrome. This replaces the previous browser-task state; it never uses the personal Chrome profile.',
    object({
      url: { type: 'string', maxLength: 8192 },
      goal: { type: 'string', minLength: 1, maxLength: 2000 },
    }),
  ),
  named(
    'preset',
    'Open a selected task preset',
    'Open the existing flights preset or an explicitly labelled local fixture. A fixture is not real-site acceptance.',
    object(
      {
        scenario: { type: 'string', enum: ['flights', 'travel', 'research'] },
        goal: { type: 'string', maxLength: 2000 },
      },
      ['scenario'],
    ),
  ),
  named(
    'predict',
    'Choose the next browser action',
    'Observe the current page and ask the configured PC decision model. Does not execute the selected browser action.',
  ),
  named(
    'act',
    'Execute the reviewed choice',
    'Execute the existing decision only on its observed page fingerprint. Browser mutations are never automatically retried.',
    object({ fingerprint: { type: 'string', minLength: 1, maxLength: 512 } }),
  ),
  named(
    'auto',
    'Run the browser task',
    'Continue the App-owned decision/action loop until its actual stopping condition. Disconnecting the viewing client does not stop the task.',
    object({ pace: { type: 'boolean' } }, []),
  ),
];
const read = (name, displayName, input, description, effect = 'read') => ({
  name,
  displayName,
  description,
  effect,
  inputSchemaJson: JSON.stringify(input),
  outputSchemaJson: JSON.stringify({ type: 'object', additionalProperties: true }),
  supportsCancel: /** @type {const} */ (false),
  retryPolicy: /** @type {const} */ ('none'),
});
export const descriptors = [
  ...commandDescriptors,
  read(
    'stop',
    'Stop the browser task',
    object({}),
    'Stop the current dedicated-browser task and discard late model output. Already executed actions are not rolled back.',
    'write',
  ),
  read(
    'state',
    'Read browser workspace',
    object({}),
    'Read the shared PC workspace, observed page content/screenshot, decisions and action trail. Never replay an action.',
  ),
  read(
    'command.read',
    'Read an explicit command result',
    object({ requestId: id }),
    'Read this caller’s original command outcome. Unknown outcomes must not be resubmitted automatically.',
  ),
  read(
    'response.read',
    'Read a large workspace response',
    object({ id, offset: { type: 'integer', minimum: 0 } }),
    'Read one bounded chunk of this caller’s original response.',
  ),
];
