#!/usr/bin/env python3
"""
Follow-up investigation for Feature 1: Driver details after payment
Let's check what jobs exist and their payment status
"""

import requests
import json

# Backend URL from environment  
BACKEND_URL = "https://transport-jobs-2--51k6g4le.preview.emergentagent.com/api"

class MoverInvestigator:
    def __init__(self):
        self.user_token = None
        self.driver_token = None
        
    def post(self, endpoint: str, data: dict, token: str = None) -> requests.Response:
        """Make POST request with optional auth"""
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return requests.post(f"{BACKEND_URL}{endpoint}", json=data, headers=headers)
    
    def get(self, endpoint: str, token: str = None) -> requests.Response:
        """Make GET request with optional auth"""
        headers = {}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return requests.get(f"{BACKEND_URL}{endpoint}", headers=headers)
    
    def login_users(self):
        """Login both test users and save tokens"""
        # Login user
        user_response = self.post("/auth/login", {
            "email": "sarah@test.com",
            "password": "Test1234!"
        })
        
        if user_response.status_code == 200:
            self.user_token = user_response.json()["token"]
            print("✅ User login successful")
        else:
            print(f"❌ User login failed: {user_response.status_code}")
            return False
        
        # Login driver
        driver_response = self.post("/auth/login", {
            "email": "james@test.com", 
            "password": "Test1234!"
        })
        
        if driver_response.status_code == 200:
            self.driver_token = driver_response.json()["token"]
            print("✅ Driver login successful")
        else:
            print(f"❌ Driver login failed: {driver_response.status_code}")
            return False
            
        return True
    
    def investigate_jobs(self):
        """Investigate all jobs and their payment status"""
        print("\n=== INVESTIGATING ALL JOBS ===")
        
        # Get all user jobs
        jobs_response = self.get("/jobs", self.user_token)
        
        if jobs_response.status_code != 200:
            print(f"❌ Failed to get jobs: {jobs_response.status_code}")
            return
        
        jobs = jobs_response.json()
        print(f"\n📊 Found {len(jobs)} total jobs")
        
        for i, job in enumerate(jobs, 1):
            print(f"\nJob {i}: {job.get('id', 'No ID')}")
            print(f"  Status: {job.get('status', 'No status')}")
            print(f"  Payment Status: {job.get('payment_status', 'None')}")
            print(f"  Assigned Driver ID: {job.get('assigned_driver_id', 'None')}")
            print(f"  Accepted Quote ID: {job.get('accepted_quote_id', 'None')}")
            
            # Get detailed job info
            if job.get('id'):
                job_details = self.get(f"/jobs/{job['id']}", self.user_token)
                if job_details.status_code == 200:
                    details = job_details.json()
                    print(f"  Has assigned_driver field: {'assigned_driver' in details}")
                    if 'assigned_driver' in details:
                        driver_info = details['assigned_driver']
                        print(f"  Assigned driver fields: {list(driver_info.keys())}")
                    
                    quotes = details.get('quotes', [])
                    print(f"  Number of quotes: {len(quotes)}")
                    for j, quote in enumerate(quotes):
                        print(f"    Quote {j+1}: status={quote.get('status')}, driver_id={quote.get('driver_id')}")
        
        # Check user history for completed jobs
        print(f"\n=== USER HISTORY ===")
        history_response = self.get("/jobs/history/user", self.user_token)
        if history_response.status_code == 200:
            history_jobs = history_response.json()
            print(f"Found {len(history_jobs)} jobs in history")
            for i, job in enumerate(history_jobs, 1):
                print(f"  History Job {i}: status={job.get('status')}, payment_status={job.get('payment_status')}")
        
        # Check driver history
        print(f"\n=== DRIVER HISTORY ===")
        driver_history_response = self.get("/driver/history", self.driver_token)
        if driver_history_response.status_code == 200:
            driver_history = driver_history_response.json()
            print(f"Found {len(driver_history)} jobs in driver history")
            for i, job in enumerate(driver_history, 1):
                print(f"  Driver History Job {i}: status={job.get('status')}, payment_status={job.get('payment_status')}")

if __name__ == "__main__":
    investigator = MoverInvestigator()
    if investigator.login_users():
        investigator.investigate_jobs()