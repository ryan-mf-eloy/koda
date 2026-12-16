import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';

const server = new McpServer({ name: 'platform-fixture', version: '1' });
server.registerTool('inspect', {}, async () => ({
  content: [
    {
      type: 'text',
      text: JSON.stringify({
        cwd: process.cwd(),
        home: process.env.HOME,
        tmp: process.env.TMPDIR,
        declared: process.env.FIXTURE_KEY === 'fixture-marker',
        unexpected: ['AWS_SECRET_ACCESS_KEY', 'NODE_OPTIONS', 'GH_TOKEN'].some(
          (name) => name in process.env,
        ),
      }),
    },
  ],
}));
await server.connect(new StdioServerTransport());
