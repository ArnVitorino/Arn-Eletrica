import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { CompanySettings, Quote } from '../types';
import { calcItemTotal, formatCurrency, formatDate } from './format';

export function calculateQuoteTotals(quote: Quote) {
  const laborSubtotal = quote.items
    .filter((i) => i.kind === 'labor')
    .reduce((sum, i) => sum + calcItemTotal(i.quantity, i.unitPrice, 0), 0);

  const materialSubtotal =
    quote.mode === 'both'
      ? quote.items
          .filter((i) => i.kind === 'material')
          .reduce((sum, i) => sum + calcItemTotal(i.quantity, i.unitPrice, i.wastePercent || 0), 0)
      : 0;

  const grossTotal = laborSubtotal + materialSubtotal;
  const discountValue = grossTotal * ((quote.discountPercent || 0) / 100);
  const netTotal = Math.max(0, grossTotal - discountValue);

  return { laborSubtotal, materialSubtotal, grossTotal, discountValue, netTotal };
}

async function loadLogoDataUrl(): Promise<string | null> {
  try {
    const res = await fetch('/logo.jpg');
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function generateQuotePDF(quote: Quote, settings: CompanySettings): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const { laborSubtotal, materialSubtotal, discountValue, netTotal } = calculateQuoteTotals(quote);

  // Header bar
  doc.setFillColor(10, 10, 10);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(245, 158, 11);
  doc.rect(0, 34, pageWidth, 2, 'F');

  const logo = await loadLogoDataUrl();
  let textX = 14;
  if (logo) {
    doc.addImage(logo, 'JPEG', 12, 4, 39, 26);
    textX = 55;
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.setFont('helvetica', 'bold');
  doc.text(settings.name || 'Arn Elétrica', textX, 15);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  const contactParts = [settings.professionalName, settings.phone, settings.city].filter(Boolean);
  doc.text(contactParts.join('  •  '), textX, 22);
  const regParts = [settings.document, settings.registration, settings.email].filter(Boolean);
  if (regParts.length) doc.text(regParts.join('  •  '), textX, 28);

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(quote.number, pageWidth - 14, 15, { align: 'right' });
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Versão V${quote.version}  •  ${formatDate(quote.createdAt)}`, pageWidth - 14, 22, { align: 'right' });
  doc.text(`Validade: ${quote.validDays} dias`, pageWidth - 14, 28, { align: 'right' });

  // Client box
  let y = 44;
  doc.setTextColor(15, 23, 42);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, y, pageWidth - 28, 24, 2, 2, 'F');
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('CLIENTE / OBRA', 18, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(`Nome: ${quote.client.name || '-'}`, 18, y + 12);
  doc.text(`Telefone: ${quote.client.phone || '-'}`, pageWidth / 2, y + 12);
  doc.text(`Endereço: ${quote.client.address || '-'}`, 18, y + 18);
  if (quote.client.document) {
    doc.text(`CPF/CNPJ: ${quote.client.document}`, pageWidth / 2, y + 18);
  }

  y += 32;

  const laborItems = quote.items.filter((i) => i.kind === 'labor');
  if (laborItems.length) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('MÃO DE OBRA', 14, y);
    autoTable(doc, {
      startY: y + 2,
      head: [['Serviço', 'Un.', 'Qtd.', 'Valor Unit.', 'Total']],
      body: laborItems.map((i) => [
        i.name,
        i.unit,
        i.quantity.toString(),
        formatCurrency(i.unitPrice),
        formatCurrency(calcItemTotal(i.quantity, i.unitPrice)),
      ]),
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      columnStyles: {
        1: { halign: 'center', cellWidth: 14 },
        2: { halign: 'center', cellWidth: 14 },
        3: { halign: 'right', cellWidth: 28 },
        4: { halign: 'right', cellWidth: 28 },
      },
      margin: { left: 14, right: 14 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  }

  const materialItems = quote.mode === 'both' ? quote.items.filter((i) => i.kind === 'material') : [];
  if (materialItems.length) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('MATERIAIS', 14, y);
    autoTable(doc, {
      startY: y + 2,
      head: [['Material', 'Un.', 'Qtd.', 'Perda', 'Unit.', 'Total']],
      body: materialItems.map((i) => [
        i.name,
        i.unit,
        i.quantity.toString(),
        `${i.wastePercent || 0}%`,
        formatCurrency(i.unitPrice),
        formatCurrency(calcItemTotal(i.quantity, i.unitPrice, i.wastePercent || 0)),
      ]),
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      headStyles: { fillColor: [217, 119, 6], textColor: 255 },
      columnStyles: {
        1: { halign: 'center', cellWidth: 12 },
        2: { halign: 'center', cellWidth: 12 },
        3: { halign: 'center', cellWidth: 14 },
        4: { halign: 'right', cellWidth: 25 },
        5: { halign: 'right', cellWidth: 25 },
      },
      margin: { left: 14, right: 14 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  }

  // Totals box
  if (y > 225) {
    doc.addPage();
    y = 20;
  }

  const boxX = pageWidth - 88;
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(boxX, y, 74, discountValue > 0 ? 34 : 28, 2, 2, 'F');
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  let ty = y + 7;
  doc.text('Mão de obra:', boxX + 4, ty);
  doc.text(formatCurrency(laborSubtotal), pageWidth - 18, ty, { align: 'right' });
  ty += 6;
  if (quote.mode === 'both') {
    doc.text('Materiais:', boxX + 4, ty);
    doc.text(formatCurrency(materialSubtotal), pageWidth - 18, ty, { align: 'right' });
    ty += 6;
  }
  if (discountValue > 0) {
    doc.text(`Desconto (${quote.discountPercent}%):`, boxX + 4, ty);
    doc.text(`- ${formatCurrency(discountValue)}`, pageWidth - 18, ty, { align: 'right' });
    ty += 6;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL:', boxX + 4, ty + 2);
  doc.text(formatCurrency(netTotal), pageWidth - 18, ty + 2, { align: 'right' });

  // Terms on left
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  let ly = y + 4;
  if (quote.executionDays) {
    doc.setFont('helvetica', 'bold');
    doc.text('Prazo de execução:', 14, ly);
    doc.setFont('helvetica', 'normal');
    doc.text(quote.executionDays, 48, ly);
    ly += 6;
  }
  if (quote.paymentTerms) {
    doc.setFont('helvetica', 'bold');
    doc.text('Condições de pagamento:', 14, ly);
    doc.setFont('helvetica', 'normal');
    const payLines = doc.splitTextToSize(quote.paymentTerms, 95);
    doc.text(payLines, 14, ly + 4);
    ly += 4 + payLines.length * 4;
  }
  if (quote.warranty) {
    doc.setFont('helvetica', 'bold');
    doc.text('Garantia:', 14, ly);
    doc.setFont('helvetica', 'normal');
    doc.text(quote.warranty, 30, ly);
    ly += 6;
  }
  if (quote.notes) {
    doc.setFont('helvetica', 'bold');
    doc.text('Observações:', 14, ly);
    doc.setFont('helvetica', 'normal');
    const noteLines = doc.splitTextToSize(quote.notes, 95);
    doc.text(noteLines, 14, ly + 4);
  }

  // Footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `${settings.name} • Proposta ${quote.number} • Página ${p} de ${totalPages}`,
      pageWidth / 2,
      290,
      { align: 'center' }
    );
  }

  const safeClient = (quote.client.name || 'cliente').replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`${quote.number}_${safeClient}.pdf`);
}

export function buildWhatsAppLink(quote: Quote, settings: CompanySettings): string {
  const { laborSubtotal, materialSubtotal, netTotal } = calculateQuoteTotals(quote);
  const modeLabel = quote.mode === 'both' ? 'Mão de Obra + Material' : 'Somente Mão de Obra';
  const lines = [
    `*ORÇAMENTO ${quote.number} (V${quote.version})*`,
    `Olá${quote.client.name ? `, ${quote.client.name}` : ''}! Segue o resumo do seu orçamento elétrico (${modeLabel}):`,
    '',
    `• Mão de obra: ${formatCurrency(laborSubtotal)}`,
    ...(quote.mode === 'both' ? [`• Materiais: ${formatCurrency(materialSubtotal)}`] : []),
    ...(quote.discountPercent > 0 ? [`• Desconto: ${quote.discountPercent}%`] : []),
    `*TOTAL: ${formatCurrency(netTotal)}*`,
    '',
    `Validade: ${quote.validDays} dias`,
    quote.paymentTerms ? `Pagamento: ${quote.paymentTerms}` : '',
    '',
    `Atenciosamente, ${settings.professionalName || settings.name}`,
  ].filter((l, i, arr) => l !== '' || arr[i - 1] !== '');

  const cleanPhone = (quote.client.phone || '').replace(/\D/g, '');
  const phonePrefix = cleanPhone.length >= 10 ? (cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`) : '';
  return `https://wa.me/${phonePrefix}?text=${encodeURIComponent(lines.join('\n'))}`;
}
