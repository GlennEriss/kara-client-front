'use client'

import { CaisseImprevueRefundPreparation, type CaisseImprevueRefundProps } from './CaisseImprevueRefundPreparation'

export default function FinalRefundCIModal(props: CaisseImprevueRefundProps) {
  return <CaisseImprevueRefundPreparation {...props} type="FINAL" />
}
