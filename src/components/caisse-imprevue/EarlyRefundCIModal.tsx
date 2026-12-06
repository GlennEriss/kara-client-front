'use client'

import { CaisseImprevueRefundPreparation, type CaisseImprevueRefundProps } from './CaisseImprevueRefundPreparation'

export default function EarlyRefundCIModal(props: CaisseImprevueRefundProps) {
  return <CaisseImprevueRefundPreparation {...props} type="EARLY" />
}
