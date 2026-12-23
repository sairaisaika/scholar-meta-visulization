import { providerContract } from './provider-contract'
import { createEvidenceService, createMemoryCache, createMemoryOnsiteSource } from '../src/service'
import { externalStub } from './fixtures'
import type { ExternalEvidenceSource } from '../src/ports'
import type { EvidenceSourceId } from '../src/types'

const fixture = (id: EvidenceSourceId, overrides: Partial<ExternalEvidenceSource> = {}): ExternalEvidenceSource => externalStub({ id, ...overrides })

providerContract('service provider contract / controlled OpenAlex namespace', over => fixture('openalex', over))

it('shared cache keeps distinct provider namespaces isolated', async () => {
  const cache = createMemoryCache()
  const make = (id: EvidenceSourceId) => createEvidenceService({ external: fixture(id), cache, onsite: createMemoryOnsiteSource([]) })
  const a = await make('openalex').getCounts('subfield', '2738')
  const b = await make('crossref').getCounts('subfield', '2738')
  expect(a.ok && a.data.node.id).toBe('openalex:2738')
  expect(b.ok && b.data.node.id).toBe('crossref:2738')
})
