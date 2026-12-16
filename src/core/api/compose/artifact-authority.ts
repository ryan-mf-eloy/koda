import { createHash } from 'node:crypto';
import * as z from 'zod';
import type { ArtifactDeps, ArtifactRootProof } from '../../artifacts';
import type { BoundSealer } from '../../secrets';

const purpose = 'artifact-location-v1';
const receipt = z.tuple([z.string().regex(/^vk_[A-Za-z0-9]{1,64}$/), z.base64().max(256)]);

function digest(p: ArtifactRootProof) {
  const binding = [p.artifactId, p.agentId, p.root, p.rootKey, p.fileKey, p.path, p.hash];
  return createHash('sha256').update(JSON.stringify(binding)).digest('hex');
}

export function artifactAuthority(sealer: BoundSealer): ArtifactDeps['authority'] {
  return {
    issue(proof) {
      const sealed = sealer.seal(purpose, proof.artifactId, digest(proof));
      if (!sealed) return null;
      return sealed.keyId + ':' + sealed.packed.toString('base64');
    },
    accepts(proof, tag) {
      if (tag.length > 384) return false;
      const pair = receipt.safeParse(tag.split(':'));
      if (!pair.success) return false;
      const [keyId, encoded] = pair.data;
      const packed = Buffer.from(encoded, 'base64');
      if (packed.toString('base64') !== encoded) return false;
      const result = sealer.open(purpose, proof.artifactId, { keyId, packed });
      return result.kind === 'ok' && result.value === digest(proof);
    },
  };
}
