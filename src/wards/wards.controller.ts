import { Controller, Get, Post, Body, Patch, Param, Delete, Query } from '@nestjs/common';
import { WardsService } from './wards.service.js';
import type { FindAllWardQuery } from './wards.service.js';
import { CreateWardDto } from './dto/create-ward.dto.js';
import { UpdateWardDto } from './dto/update-ward.dto.js';

@Controller('wards')
export class WardsController {
  constructor(private readonly wardsService: WardsService) { }

  @Post()
  create(@Body() createWardDto: CreateWardDto) {
    return this.wardsService.create(createWardDto);
  }

  @Get("/all")
  findAll() {
    return this.wardsService.findAll();
  }

  @Get()
  findWardsWithPagination(@Query() query: FindAllWardQuery) {
    return this.wardsService.findProvincesWithPagination(query);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.wardsService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateWardDto: UpdateWardDto) {
    return this.wardsService.update(+id, updateWardDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.wardsService.remove(+id);
  }
}
