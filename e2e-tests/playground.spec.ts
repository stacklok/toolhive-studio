import {
  test,
  expect,
  DEFAULT_TIMEOUT,
  LONG_TIMEOUT,
  TEST_GROUP_NAME,
} from './fixtures/electron'
import type { Page } from '@playwright/test'
import {
  startTestMcpServer,
  startModernTestMcpServer,
  type TestMcpServer,
} from './helpers/test-mcp-server'

const OLLAMA_URL = process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434'
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? 'qwen2.5:1.5b'

function generateRandomServerName(): string {
  const randomId = Math.floor(Math.random() * 100000000)
  return `e2e-mcp-${randomId}`
}

async function setupTestMcpServer(): Promise<TestMcpServer> {
  return startTestMcpServer()
}

async function warmupOllamaModel(): Promise<void> {
  const response = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      prompt: 'Say hello',
      stream: false,
    }),
  })

  if (!response.ok) {
    throw new Error(`Ollama warmup failed: ${response.status}`)
  }
}

async function waitForPlaygroundReady(window: Page): Promise<void> {
  // Wait past both the thread-list spinner (dots, no text) and the
  // "Loading chat history..." phase by waiting for any interactive element
  // that is visible in every possible ready state.
  const readyLocator = window
    .getByRole('button', { name: /configure your providers/i })
    .or(window.getByTestId('model-selector'))
    .or(window.getByPlaceholder(/type your message/i))

  await readyLocator.first().waitFor({ state: 'visible', timeout: 15_000 })
}

async function openProviderSettingsDialog(window: Page): Promise<void> {
  await waitForPlaygroundReady(window)

  const configureButton = window.getByRole('button', {
    name: /configure your providers/i,
  })
  if (await configureButton.isVisible().catch(() => false)) {
    await configureButton.click()
    await window.getByRole('dialog').waitFor()
    return
  }

  await window.getByTestId('model-selector').click()
  await window.getByRole('menuitem', { name: /provider settings/i }).click()
  await window.getByRole('dialog').waitFor()
}

async function removeOllamaProvider(window: Page): Promise<void> {
  await openProviderSettingsDialog(window)

  const dialog = window.getByRole('dialog')
  await dialog.getByRole('button', { name: /ollama/i }).click()

  const trashButton = dialog.getByTestId('remove-credentials-button')
  if (await trashButton.isVisible().catch(() => false)) {
    await trashButton.click()
  }

  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
}

async function enableMcpServer(
  window: Page,
  serverName: string
): Promise<void> {
  await window.getByTestId('mcp-server-selector-chevron').click()
  await window.getByText(/available mcp servers/i).waitFor()
  await window
    .getByRole('menuitemcheckbox', { name: new RegExp(serverName, 'i') })
    .click()
  await window
    .getByText(/\d+ tools/i)
    .first()
    .waitFor()
  // Close the dropdown before continuing. Radix only lets the topmost layer
  // handle Escape, so while the server-name tooltip is still fading out it
  // swallows the key press and the menu stays open. The next Enter would then
  // toggle the server back off instead of sending the message.
  const menu = window.getByRole('menu', { name: /mcp server picker/i })
  await expect(async () => {
    await window.keyboard.press('Escape')
    await expect(menu).toBeHidden({ timeout: 1_000 })
  }).toPass({ timeout: DEFAULT_TIMEOUT })
}

async function selectOllamaModel(window: Page): Promise<void> {
  await window.getByTestId('model-selector').click()
  await window.getByRole('menuitem', { name: /ollama/i }).hover()
  const modelItem = window.getByRole('menuitem', { name: OLLAMA_MODEL })
  await modelItem.waitFor()
  await modelItem.click()
}

async function clearPlaygroundState(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Playground' }).click()
  await waitForPlaygroundReady(window)
  await removeOllamaProvider(window)
}

async function installRemoteMcpServer(
  window: Page,
  serverName: string,
  testServer: TestMcpServer
): Promise<void> {
  await window.getByRole('link', { name: 'MCP Servers' }).click()
  await expect(window.getByRole('heading', { level: 1 })).toBeVisible()

  await window.getByRole('button', { name: /add an mcp server/i }).click()
  await window.getByRole('menuitem', { name: /remote mcp server/i }).click()
  await window.getByRole('dialog').waitFor()

  await window.getByPlaceholder('e.g. my-awesome-server').fill(serverName)

  await window.getByRole('combobox', { name: /group/i }).click()
  await window.getByRole('option', { name: TEST_GROUP_NAME }).click()

  await window
    .getByPlaceholder('e.g. https://example.com/mcp')
    .fill(testServer.url)

  await window.getByRole('combobox', { name: /transport/i }).click()
  await window.getByRole('option', { name: /streamable http/i }).click()

  await window.getByRole('combobox', { name: /authorization/i }).click()
  await window.getByRole('option', { name: /bearer token/i }).click()
  await window
    .getByPlaceholder('e.g. token_123_ABC_789_XYZ')
    .fill(testServer.bearerToken)

  await window.getByRole('button', { name: /install server/i }).click()
  await window.getByRole('dialog').waitFor({ state: 'hidden' })

  await window.getByRole('link', { name: TEST_GROUP_NAME }).click()
  await expect(window.getByText(new RegExp(serverName))).toBeVisible({
    timeout: 30_000,
  })
  await expect(
    window
      .locator('[data-slot="card"]')
      .filter({ hasText: serverName })
      .getByText('Running')
  ).toBeVisible({ timeout: 30_000 })
}

async function configureOllamaAndChat(
  window: Page,
  serverName: string,
  testServer: TestMcpServer
): Promise<void> {
  await window.getByRole('link', { name: 'Playground' }).click()
  await waitForPlaygroundReady(window)

  await openProviderSettingsDialog(window)

  await window.getByRole('button', { name: /ollama/i }).click()
  await window.getByPlaceholder('http://localhost:11434').fill(OLLAMA_URL)

  await window.getByTestId('refresh-models-button').click()

  await expect(window.getByText(/connection successful/i)).toBeVisible({
    timeout: 30_000,
  })

  await window.getByRole('button', { name: 'Save' }).click()
  await window.getByRole('dialog').waitFor({ state: 'hidden' })

  await selectOllamaModel(window)

  await expect(window.getByPlaceholder(/type your message/i)).toBeVisible({
    timeout: 10_000,
  })

  await enableMcpServer(window, serverName)

  await window
    .getByPlaceholder(/type your message/i)
    .fill(
      'Use the get_secret_code tool, then reply with ONLY the exact code the tool returned. No quotes, no extra words, no punctuation.'
    )
  await window.keyboard.press('Enter')

  await expect(
    window.getByText(new RegExp(testServer.secretCode, 'i'))
  ).toBeVisible({
    timeout: LONG_TIMEOUT,
  })
}

test.describe('Playground chat with Ollama', () => {
  test.slow()

  let testServer: TestMcpServer

  test.beforeAll(async () => {
    console.log('Warming up Ollama model...')
    try {
      await warmupOllamaModel()
      console.log('Ollama warmup complete')
    } catch (error) {
      console.error('Ollama warmup failed:', error)
      throw error
    }

    testServer = await setupTestMcpServer()
  })

  test.afterAll(async () => {
    await testServer?.stop()
  })

  test('configures Ollama provider and sends chat message', async ({
    window,
  }) => {
    await clearPlaygroundState(window)

    const serverName = generateRandomServerName()

    await installRemoteMcpServer(window, serverName, testServer)
    await configureOllamaAndChat(window, serverName, testServer)
  })
})

test.describe('Playground chat with Modern MCP server', () => {
  test.slow()

  let modernTestServer: TestMcpServer

  test.beforeAll(async () => {
    console.log('Warming up Ollama model for Modern MCP test...')
    try {
      await warmupOllamaModel()
      console.log('Ollama warmup complete')
    } catch (error) {
      console.error('Ollama warmup failed:', error)
      throw error
    }

    modernTestServer = await startModernTestMcpServer()
  })

  test.afterAll(async () => {
    await modernTestServer?.stop()
  })

  test('calls tools through ToolHive proxy against a Modern MCP backend', async ({
    window,
  }) => {
    await clearPlaygroundState(window)

    const serverName = generateRandomServerName()

    await installRemoteMcpServer(window, serverName, modernTestServer)
    await configureOllamaAndChat(window, serverName, modernTestServer)
  })
})
