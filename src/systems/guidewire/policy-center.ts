import type { SystemId } from '../../config/environments';
import { GuideWireSystem } from './guidewire-system';

export class PolicyCenter extends GuideWireSystem {
  readonly id: SystemId = 'pc';
  readonly name = 'PolicyCenter';

  // PC-specific page objects / entry points grow from here, e.g.:
  // get policyFile() { return new PolicyFilePage(this.page, this.logger); }
}
