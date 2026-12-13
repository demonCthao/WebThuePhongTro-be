import { Module } from "@nestjs/common";
import { RentalContractPdfService } from "./rental-contract-pdf.service.js";

@Module({
    providers: [
        RentalContractPdfService,
    ],
    exports: [
        RentalContractPdfService,
    ],
})
export class RentalContractModule { }