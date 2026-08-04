import type { SystemId } from '../../config/environments';
import { GuideWireSystem } from './guidewire-system';

export class ClaimCenter extends GuideWireSystem {
  readonly id: SystemId = 'cc';
  readonly name = 'ClaimCenter';
}
