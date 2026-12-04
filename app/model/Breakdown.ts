export class Breakdown {
  name: string;
  acceptedPrompts: number;
  suggestedPrompts: number;
  suggestedLinesOfCode: number;
  acceptedLinesOfCode: number;
  acceptanceRateByCount: number;
  acceptanceRateByLines: number;

  constructor(value: Omit<Breakdown, 'acceptanceRateByCount' | 'acceptanceRateByLines'> & Partial<Pick<Breakdown, 'acceptanceRateByCount' | 'acceptanceRateByLines'>>) {
    const data = value as Breakdown;
    this.name = data.name;
    this.acceptedPrompts = data.acceptedPrompts;
    this.suggestedPrompts = data.suggestedPrompts;
    this.suggestedLinesOfCode = data.suggestedLinesOfCode;
    this.acceptedLinesOfCode = data.acceptedLinesOfCode;
    this.acceptanceRateByCount = data.acceptanceRateByCount;
    this.acceptanceRateByLines = data.acceptanceRateByLines;
  }
}