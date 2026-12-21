/** Converte um item gravado no evento de domínio (sem dados pessoais). */
export function toEvent(item) {
  const { id: simulationId, pk, sk, vehicleLabel, price, payment, downPayment, installments, proposal } = item;
  if (item.status === "RECEIVED") {
    return {
      DetailType: "SimulationRequested",
      Detail: { simulationId, pk, sk, vehicleLabel, price, payment, downPayment, installments },
    };
  }
  return { DetailType: "SimulationProcessed", Detail: { simulationId, vehicleLabel, payment, proposal } };
}
