#!/usr/bin/env python3
"""
Quick diagnostic test for quote acceptance issue
"""

import requests
import json

BASE_URL = "https://transport-jobs-2--51k6g4le.preview.emergentagent.com/api"
USER_CREDENTIALS = {"email": "sarah@test.com", "password": "Test1234!"}

# Login first
login_response = requests.post(f"{BASE_URL}/auth/login", json=USER_CREDENTIALS, timeout=30)
if login_response.status_code == 200:
    token = login_response.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}
    
    # Get jobs
    jobs_response = requests.get(f"{BASE_URL}/jobs", headers=headers, timeout=30)
    if jobs_response.status_code == 200:
        jobs = jobs_response.json()
        if jobs:
            job_id = jobs[0]["id"]
            print(f"Found job: {job_id}")
            
            # Get job details
            job_response = requests.get(f"{BASE_URL}/jobs/{job_id}", headers=headers, timeout=30)
            if job_response.status_code == 200:
                job_data = job_response.json()
                quotes = job_data.get("quotes", [])
                print(f"Found {len(quotes)} quotes:")
                
                for i, quote in enumerate(quotes):
                    print(f"Quote {i+1}: ID={quote.get('id')}, Accepted={quote.get('accepted', False)}")
                    
                    # Try to accept if not already accepted
                    if not quote.get('accepted', False):
                        quote_id = quote['id']
                        accept_response = requests.post(f"{BASE_URL}/quotes/{quote_id}/accept", headers=headers, timeout=30)
                        print(f"Accept response for quote {quote_id}: Status={accept_response.status_code}")
                        if accept_response.status_code != 200:
                            print(f"Error response: {accept_response.text}")
                        else:
                            print(f"Accept response: {accept_response.json()}")
                    else:
                        print(f"Quote {quote['id']} already accepted")
            else:
                print(f"Job details error: {job_response.status_code}")
        else:
            print("No jobs found")
    else:
        print(f"Jobs error: {jobs_response.status_code}")
else:
    print(f"Login error: {login_response.status_code}")