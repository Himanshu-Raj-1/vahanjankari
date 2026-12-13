export function buildOpenApiSpec(serverUrl: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'VahanJankari Production REST API',
      version: '2.0.0',
      description:
        'Modular Node.js + Express + Supabase PostgreSQL + Drizzle ORM + Supabase Auth + Supabase Storage backend for VahanJankari RC Verification, Driving Licence Verification, Cashfree Production Payments, and Used Car Dealer Partner Program.',
    },
    servers: [{ url: serverUrl }],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Supabase Auth Access Token passed via Authorization: Bearer <token>',
        },
      },
    },
    paths: {
      '/api/health': {
        get: {
          tags: ['Health'],
          summary: 'Health and runtime readiness summary (secret-free)',
          responses: { '200': { description: 'Service status & component configuration summary' } },
        },
      },
      '/api/ready': {
        get: {
          tags: ['Health'],
          summary: 'Readiness probe for container orchestrators',
          responses: {
            '200': { description: 'Ready' },
            '503': { description: 'Not ready (database disconnected)' },
          },
        },
      },
      '/api/auth/verify': {
        post: {
          tags: ['Auth'],
          security: [{ BearerAuth: [] }],
          summary: 'Verify Supabase JWT and resolve server-side profile & admin role',
          responses: { '200': { description: 'Verified user & profile' }, '401': { description: 'Unauthorized' } },
        },
      },
      '/api/vehicle/search': {
        post: {
          tags: ['Verification (RC & DL)'],
          summary: 'Lookup masked Vehicle RC preview via Way2API',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['registrationNumber'],
                  properties: { registrationNumber: { type: 'string', example: 'DL01AB1234' } },
                },
              },
            },
          },
          responses: { '200': { description: 'Masked RC preview or provider status' } },
        },
      },
      '/api/dl/search': {
        post: {
          tags: ['Verification (RC & DL)'],
          summary: 'Lookup masked Driving Licence preview via Way2API',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['licenceNumber', 'dob'],
                  properties: {
                    licenceNumber: { type: 'string', example: 'DL0120180012345' },
                    dob: { type: 'string', example: '1995-08-15' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Masked DL preview or provider status' } },
        },
      },
      '/api/payments/cashfree/config': {
        get: {
          tags: ['Payments (Cashfree Production)'],
          summary: 'Public Cashfree Production status (no secrets)',
          responses: { '200': { description: 'Public Cashfree readiness metadata' } },
        },
      },
      '/api/payments/cashfree/orders': {
        post: {
          tags: ['Payments (Cashfree Production)'],
          security: [{ BearerAuth: [] }],
          summary: 'Create or reuse a Cashfree Production order session',
          responses: { '200': { description: 'Cashfree payment session created' } },
        },
      },
      '/api/payments/cashfree/orders/{vahanOrderId}/verify': {
        post: {
          tags: ['Payments (Cashfree Production)'],
          security: [{ BearerAuth: [] }],
          summary: 'Server-side verification of Cashfree order + payment status',
          responses: { '200': { description: 'Verified payment state' } },
        },
      },
      '/api/payments/cashfree/orders/{vahanOrderId}/unlock-report': {
        post: {
          tags: ['Reports'],
          security: [{ BearerAuth: [] }],
          summary: 'Unlock full RC/DL report after verified PAID Cashfree transaction',
          responses: { '200': { description: 'Unlocked report data & storage metadata' } },
        },
      },
      '/api/webhooks/cashfree': {
        post: {
          tags: ['Webhooks'],
          summary: 'Cashfree webhook receiver (raw-body HMAC-SHA256 + timestamp verified)',
          responses: { '200': { description: 'Webhook processed' }, '401': { description: 'Invalid signature' } },
        },
      },
      '/api/partner/application': {
        get: { tags: ['Partner Program'], security: [{ BearerAuth: [] }], summary: 'Get own partner application' },
        post: { tags: ['Partner Program'], security: [{ BearerAuth: [] }], summary: 'Create partner application' },
      },
      '/api/partner/docs/upload': {
        post: {
          tags: ['Partner Program'],
          security: [{ BearerAuth: [] }],
          summary: 'Upload validated JPG/PNG/PDF document to private Supabase Storage',
          responses: { '201': { description: 'Document stored in private bucket' } },
        },
      },
      '/api/admin/cashfree/transactions': {
        get: {
          tags: ['Admin'],
          security: [{ BearerAuth: [] }],
          summary: 'List Cashfree Production ledger & reconciliation summary',
          responses: { '200': { description: 'Ledger list' }, '403': { description: 'Admin only' } },
        },
      },
    },
  };
}

export function renderSwaggerUiHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>VahanJankari API Documentation</title>
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      window.ui = SwaggerUIBundle({
        url: '/api/openapi.json',
        dom_id: '#swagger-ui',
        presets: [SwaggerUIBundle.presets.apis],
        layout: 'BaseLayout'
      });
    </script>
  </body>
</html>`;
}
