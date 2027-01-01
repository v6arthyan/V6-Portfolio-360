"""M01 workflow preferences, per-review progress and validation."""
from typing import Literal
from pydantic import BaseModel, Field, field_validator
ANALYSES=("valuation","cashflows","sip","xirr","returns","benchmark","category","risk","rolling","allocation","amc","stock","sector","overlap","sif","health","research","shortlist","rebalance")
SECTIONS=("Summary","Holdings","Valuation","Scenario","Performance & risk","Overlap & exposure","Health score")
STAGES=("Overview","Statement","Analysis selection","Holdings","Valuation & SIP","Performance & risk","Overlap & exposure","Health score","Alternatives","Rebalance model","Report","Follow-up")
SCHEMA="""CREATE TABLE IF NOT EXISTS workspace_preferences(owner TEXT PRIMARY KEY,data BLOB NOT NULL);"""
class Selection(BaseModel):
    analysis:list[str]=Field(max_length=len(ANALYSES))
    report_sections:list[str]=Field(max_length=len(SECTIONS))
    @field_validator("analysis","report_sections")
    @classmethod
    def validate_selection(cls,v,info):
        allowed=ANALYSES if info.field_name=="analysis" else SECTIONS
        if len(v)!=len(set(v)) or not set(v)<=set(allowed):
            raise ValueError("Invalid selection")
        return v
class Template(Selection):
    name:str=Field(min_length=1,max_length=60)
    @field_validator("name")
    @classmethod
    def trim_name(cls,v):
        if not v.strip():raise ValueError("Template name required")
        return v.strip()
class Progress(Selection):
    revision:int=Field(ge=0)
    stage:str
    visited:list[str]=Field(max_length=len(STAGES))
    input_changed:bool=False
    @field_validator("stage")
    @classmethod
    def validate_stage(cls,v):
        if v not in STAGES:raise ValueError("Unknown stage")
        return v
    @field_validator("visited")
    @classmethod
    def validate_visited(cls,v):
        if len(v)!=len(set(v)) or not set(v)<=set(STAGES):raise ValueError("Unknown stage")
        return v
def defaults():
    return {"analysis":list(ANALYSES),"report_sections":list(SECTIONS)}
def fresh(selection=None,changed=False):
    return {**(selection or defaults()),"revision":0,"stage":"Statement" if changed else "Overview","visited":["Statement" if changed else "Overview"],"input_changed":changed}
