import type { SystemId } from '../../config/environments';
import { GuideWireSystem } from './guidewire-system';

export class BillingCenter extends GuideWireSystem {
  readonly id: SystemId = 'bc';
  readonly name = 'BillingCenter';
}
