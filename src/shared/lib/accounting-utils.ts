/**
 * ZatcaService - Mock service for ZATCA FATOORA compliance requirements.
 * Simulates hashing, signing, and QR code generation for Phase 1 & 2.
 */
export class ZatcaService {
  /**
   * Generates a mock QR code in Base64 (Simulating TLV format for ZATCA)
   */
  static generateQR(invoice: any): string {
    const tlvData = `Seller: GreenLabLIMS KSA | VAT: 300012345600003 | Date: ${invoice.issueDate} | Total: ${invoice.total} | VAT Total: ${invoice.vat}`;
    return btoa(tlvData);
  }

  /**
   * Generates a mock Hash (SHA-256 simulation) for Phase 2
   */
  static generateHash(invoice: any): string {
    return `sha256:${Math.random().toString(16).slice(2, 42)}`;
  }

  /**
   * Simulates reporting an invoice to ZATCA via API
   */
  static async reportToZatca(invoice: any): Promise<{ success: boolean; irn?: string }> {
    return new Promise((resolve) => {
      setTimeout(() => {
        resolve({
          success: true,
          irn: `ZATCA-IRN-${Math.random().toString(36).toUpperCase().slice(2, 10)}`
        });
      }, 1500);
    });
  }
}
