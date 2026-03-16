#!/usr/bin/env python3
"""
Backend testing script for Mover app
Testing the 4 specific features requested:

1. Driver details shown to user after payment (assigned_driver field)
2. Completed jobs disappear from dashboard, appear in history  
3. Driver verification with new fields (phone, license_plate, vehicle_photo)
4. Payment callback page returns HTML

Test users:
- User: sarah@test.com / Test1234!
- Driver: james@test.com / Test1234!
"""

import requests
import json
import base64
from typing import Dict, Optional

# Backend URL from environment
BACKEND_URL = "https://relocation-hub-48.preview.emergentagent.com/api"

class MoverTester:
    def __init__(self):
        self.user_token = None
        self.driver_token = None
        self.test_results = {}
        
    def log_test(self, test_name: str, status: str, details: str = ""):
        """Log test results"""
        self.test_results[test_name] = {"status": status, "details": details}
        print(f"[{status}] {test_name}: {details}")
    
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
        print("\n=== LOGGING IN TEST USERS ===")
        
        # Login user
        user_response = self.post("/auth/login", {
            "email": "sarah@test.com",
            "password": "Test1234!"
        })
        
        if user_response.status_code == 200:
            self.user_token = user_response.json()["token"]
            self.log_test("User Login", "PASS", "Successfully logged in sarah@test.com")
        else:
            self.log_test("User Login", "FAIL", f"Status: {user_response.status_code}, Response: {user_response.text}")
            return False
        
        # Login driver
        driver_response = self.post("/auth/login", {
            "email": "james@test.com", 
            "password": "Test1234!"
        })
        
        if driver_response.status_code == 200:
            self.driver_token = driver_response.json()["token"]
            self.log_test("Driver Login", "PASS", "Successfully logged in james@test.com")
        else:
            self.log_test("Driver Login", "FAIL", f"Status: {driver_response.status_code}, Response: {driver_response.text}")
            return False
            
        return True
    
    def test_driver_details_after_payment(self):
        """Feature 1: Driver details shown to user after payment"""
        print("\n=== TESTING FEATURE 1: DRIVER DETAILS AFTER PAYMENT ===")
        
        # Get user jobs to find a job with driver_assigned or paid status
        jobs_response = self.get("/jobs", self.user_token)
        
        if jobs_response.status_code != 200:
            self.log_test("Get Jobs for Driver Details", "FAIL", f"Failed to get jobs: {jobs_response.status_code}")
            return
        
        jobs = jobs_response.json()
        paid_or_assigned_job = None
        
        for job in jobs:
            if job.get("status") in ["driver_assigned", "paid"]:
                paid_or_assigned_job = job
                break
        
        if not paid_or_assigned_job:
            self.log_test("Find Driver Assigned/Paid Job", "FAIL", "No jobs found with driver_assigned or paid status")
            return
        
        self.log_test("Find Driver Assigned/Paid Job", "PASS", f"Found job {paid_or_assigned_job['id']} with status: {paid_or_assigned_job['status']}")
        
        # Get job details to check for assigned_driver field
        job_id = paid_or_assigned_job["id"]
        job_details_response = self.get(f"/jobs/{job_id}", self.user_token)
        
        if job_details_response.status_code != 200:
            self.log_test("Get Job Details for Driver Info", "FAIL", f"Failed to get job details: {job_details_response.status_code}")
            return
        
        job_details = job_details_response.json()
        
        # Check if job has assigned_driver field with required details
        if job_details.get("payment_status") == "paid" and "assigned_driver" in job_details:
            assigned_driver = job_details["assigned_driver"]
            required_fields = ["full_name", "profile_photo", "phone", "license_plate", "vehicle_photo", "vehicle_type"]
            missing_fields = [field for field in required_fields if field not in assigned_driver or assigned_driver[field] is None]
            
            if missing_fields:
                self.log_test("Assigned Driver Fields", "FAIL", f"Missing fields in assigned_driver: {missing_fields}")
            else:
                self.log_test("Assigned Driver Fields", "PASS", f"All required fields present: {list(assigned_driver.keys())}")
        else:
            self.log_test("Assigned Driver Field", "FAIL", f"No assigned_driver field found for paid job or job not paid. Payment status: {job_details.get('payment_status')}")
        
        # Check quotes for driver info when payment_status is paid
        quotes = job_details.get("quotes", [])
        for quote in quotes:
            if quote.get("status") == "accepted" and job_details.get("payment_status") == "paid":
                quote_driver = quote.get("driver", {})
                if "phone" in quote_driver and "license_plate" in quote_driver:
                    self.log_test("Quote Driver Details After Payment", "PASS", f"Quote contains phone and license_plate for paid job")
                else:
                    self.log_test("Quote Driver Details After Payment", "FAIL", f"Quote missing phone or license_plate: {quote_driver.keys()}")
                break
        else:
            self.log_test("Quote Driver Details After Payment", "INFO", "No accepted quotes found for paid job")
    
    def test_completed_jobs_history_separation(self):
        """Feature 2: Completed jobs disappear from dashboard, appear in history"""
        print("\n=== TESTING FEATURE 2: COMPLETED JOBS HISTORY SEPARATION ===")
        
        # Test user dashboard - should NOT show completed jobs
        jobs_response = self.get("/jobs", self.user_token)
        if jobs_response.status_code == 200:
            jobs = jobs_response.json()
            completed_jobs_in_dashboard = [job for job in jobs if job.get("status") == "completed"]
            
            if completed_jobs_in_dashboard:
                self.log_test("User Dashboard No Completed Jobs", "FAIL", f"Found {len(completed_jobs_in_dashboard)} completed jobs in dashboard")
            else:
                self.log_test("User Dashboard No Completed Jobs", "PASS", f"No completed jobs in dashboard. Shows {len(jobs)} active jobs")
        else:
            self.log_test("User Dashboard No Completed Jobs", "FAIL", f"Failed to get user jobs: {jobs_response.status_code}")
        
        # Test user history - should show completed jobs
        history_response = self.get("/jobs/history/user", self.user_token)
        if history_response.status_code == 200:
            history_jobs = history_response.json()
            completed_jobs_in_history = [job for job in history_jobs if job.get("status") == "completed"]
            
            self.log_test("User History Shows Completed Jobs", "PASS" if completed_jobs_in_history else "INFO", 
                         f"Found {len(completed_jobs_in_history)} completed jobs in history")
        else:
            self.log_test("User History Shows Completed Jobs", "FAIL", f"Failed to get user history: {history_response.status_code}")
        
        # Test driver dashboard - should NOT show completed jobs  
        driver_jobs_response = self.get("/driver/my-jobs", self.driver_token)
        if driver_jobs_response.status_code == 200:
            driver_jobs = driver_jobs_response.json()
            completed_driver_jobs = [job for job in driver_jobs if job.get("status") == "completed"]
            
            if completed_driver_jobs:
                self.log_test("Driver Dashboard No Completed Jobs", "FAIL", f"Found {len(completed_driver_jobs)} completed jobs in driver dashboard")
            else:
                self.log_test("Driver Dashboard No Completed Jobs", "PASS", f"No completed jobs in driver dashboard. Shows {len(driver_jobs)} active jobs")
        else:
            self.log_test("Driver Dashboard No Completed Jobs", "FAIL", f"Failed to get driver jobs: {driver_jobs_response.status_code}")
        
        # Test driver history - should show completed jobs
        driver_history_response = self.get("/driver/history", self.driver_token)
        if driver_history_response.status_code == 200:
            driver_history = driver_history_response.json()
            completed_in_driver_history = [job for job in driver_history if job.get("status") == "completed"]
            
            self.log_test("Driver History Shows Completed Jobs", "PASS" if completed_in_driver_history else "INFO",
                         f"Found {len(completed_in_driver_history)} completed jobs in driver history")
        else:
            self.log_test("Driver History Shows Completed Jobs", "FAIL", f"Failed to get driver history: {driver_history_response.status_code}")
    
    def test_driver_verification_new_fields(self):
        """Feature 3: Driver verification with new fields"""
        print("\n=== TESTING FEATURE 3: DRIVER VERIFICATION NEW FIELDS ===")
        
        # Create a test base64 image (1x1 pixel JPEG)
        test_image_b64 = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2wBDAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAv/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwA/8A8A"
        
        verification_data = {
            "vehicle_type": "van",
            "bus_seats": None,
            "license_doc": test_image_b64,
            "roadworthy_doc": test_image_b64, 
            "police_clearance_doc": test_image_b64,
            "id_doc": test_image_b64,
            "profile_photo": test_image_b64,
            # New fields being tested
            "phone": "+27812345678",
            "license_plate": "CA 123-456", 
            "vehicle_photo": test_image_b64
        }
        
        verify_response = self.post("/driver/verify", verification_data, self.driver_token)
        
        if verify_response.status_code == 200:
            self.log_test("Driver Verification New Fields", "PASS", "Driver verification with new fields accepted")
            
            # Verify the new fields were saved by checking driver profile or job details
            # This is indirect verification since there's no direct endpoint to get verification details
            driver_jobs = self.get("/driver/my-jobs", self.driver_token)
            if driver_jobs.status_code == 200:
                self.log_test("Driver Verification Field Storage", "PASS", "Driver can still access jobs after verification with new fields")
        else:
            self.log_test("Driver Verification New Fields", "FAIL", 
                         f"Status: {verify_response.status_code}, Response: {verify_response.text}")
    
    def test_payment_callback_page(self):
        """Feature 4: Payment callback page"""
        print("\n=== TESTING FEATURE 4: PAYMENT CALLBACK PAGE ===")
        
        # Test payment callback endpoint
        callback_url = f"{BACKEND_URL}/payment/callback?reference=test123&job_id=abc"
        callback_response = requests.get(callback_url)
        
        if callback_response.status_code == 200:
            response_text = callback_response.text
            if "Payment Successful" in response_text and "html" in response_text.lower():
                self.log_test("Payment Callback HTML", "PASS", "Returns HTML page with 'Payment Successful' message")
            else:
                self.log_test("Payment Callback HTML", "FAIL", f"Does not contain expected HTML or text. Content: {response_text[:200]}")
        else:
            self.log_test("Payment Callback HTML", "FAIL", f"Status: {callback_response.status_code}")
    
    def run_all_tests(self):
        """Run all tests in sequence"""
        print("Starting Mover Backend Testing...")
        print("=" * 50)
        
        # Login first
        if not self.login_users():
            print("❌ Cannot proceed without authentication")
            return
        
        # Run all feature tests
        self.test_driver_details_after_payment()
        self.test_completed_jobs_history_separation()
        self.test_driver_verification_new_fields()
        self.test_payment_callback_page()
        
        # Summary
        print("\n" + "=" * 50)
        print("TEST SUMMARY")
        print("=" * 50)
        
        total_tests = len(self.test_results)
        passed_tests = len([r for r in self.test_results.values() if r["status"] == "PASS"])
        failed_tests = len([r for r in self.test_results.values() if r["status"] == "FAIL"])
        info_tests = len([r for r in self.test_results.values() if r["status"] == "INFO"])
        
        for test_name, result in self.test_results.items():
            status_emoji = "✅" if result["status"] == "PASS" else "❌" if result["status"] == "FAIL" else "ℹ️"
            print(f"{status_emoji} {test_name}: {result['details']}")
        
        print(f"\nResults: {passed_tests} PASSED, {failed_tests} FAILED, {info_tests} INFO out of {total_tests} total")
        
        return self.test_results

if __name__ == "__main__":
    tester = MoverTester()
    results = tester.run_all_tests()